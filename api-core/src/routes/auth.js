import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { query, tx } from '../db.js';
import { config } from '../config.js';
import { mailReady, sendMail } from '../mail.js';
import { HttpError, forgetPasswordChange, signToken, toHandle } from '../auth.js';
import { rateLimit } from '../security.js';

const DUMMY_HASH = bcrypt.hashSync('senha-falsa-para-igualar-o-tempo', 10);
const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 40 });

export const authRoutes = Router();

export function publicProfile(u, counts = {}) {
  return {
    id: u.id,
    username: u.username,
    handle: u.handle,
    email: u.email,
    isGuest: false,
    isAdmin: Boolean(u.is_admin),
    favoriteFormat: u.favorite_format ?? 'Commander / EDH',
    totalCards: counts.totalCards ?? 0,
    totalDecks: counts.totalDecks ?? 0,
  };
}

function readCredentials(body) {
  const email = String(body?.email ?? '').trim().toLowerCase();
  const password = String(body?.password ?? '');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'E-mail inválido');
  if (password.length < 6) throw new HttpError(400, 'A senha precisa de pelo menos 6 caracteres');
  if (password.length > 72) throw new HttpError(400, 'A senha pode ter no máximo 72 caracteres');
  return { email, password };
}

authRoutes.post('/register', authLimit, async (req, res) => {
  const { email, password } = readCredentials(req.body);
  const username = String(req.body.username ?? email.split('@')[0]).trim().slice(0, 40) || 'Planeswalker';
  const hash = await bcrypt.hash(password, 10);
  try {
    const [user] = await query(
      `insert into users (email, username, handle, password_hash)
       values ($1, $2, $3, $4) returning *`,
      [email, username, toHandle(username), hash],
    );
    const profile = publicProfile(user);
    res.status(201).json({ token: signToken(profile), user: profile });
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, 'Esse e-mail já tem conta');
    throw err;
  }
});

authRoutes.post('/login', authLimit, async (req, res) => {
  const { email, password } = readCredentials(req.body);
  const [user] = await query('select * from users where email = $1', [email]);
  const ok = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !ok) {
    throw new HttpError(401, 'E-mail ou senha errados');
  }
  const profile = publicProfile(user);
  res.json({ token: signToken(profile), user: profile });
});

const RESET_TTL_MIN = 60;
const RESET_COOLDOWN_S = 60;
const sha256 = v => crypto.createHash('sha256').update(v).digest('hex');
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const WINDOW_MS = 15 * 60 * 1000;
const hits = new Map();
function tooMany(ip) {
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter(t => now - t < WINDOW_MS);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some(t => now - t < WINDOW_MS)) hits.delete(k);
  return list.length > 10;
}

async function sendResetMail(to, name, link) {
  if (!mailReady()) {
    console.warn(`E-mail não configurado: link de recuperação de ${to}: ${link}`);
    return;
  }
  await sendMail({
    to,
    subject: 'Recuperar sua senha do Grimório',
    text:
      `Olá, ${name}!\n\nPediram pra trocar a senha da sua conta no Grimório. ` +
      `Abra o link abaixo pra criar uma senha nova (vale por ${RESET_TTL_MIN} minutos e só funciona uma vez):\n\n${link}\n\n` +
      `Se não foi você, pode ignorar este e-mail: sua senha continua a mesma.`,
    html:
      `<p>Olá, ${esc(name)}!</p>` +
      `<p>Pediram pra trocar a senha da sua conta no Grimório. Clique no botão pra criar uma senha nova ` +
      `(vale por ${RESET_TTL_MIN} minutos e só funciona uma vez).</p>` +
      `<p><a href="${esc(link)}" style="background:#f5a623;color:#101522;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">Criar senha nova</a></p>` +
      `<p style="color:#666;font-size:12px">Se o botão não abrir, copie este endereço no navegador:<br>${esc(link)}</p>` +
      `<p style="color:#666;font-size:12px">Se não foi você, pode ignorar este e-mail: sua senha continua a mesma.</p>`,
  });
}

authRoutes.post('/forgot', async (req, res) => {
  if (tooMany(req.ip)) throw new HttpError(429, 'Muitos pedidos. Tente de novo em alguns minutos.');
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'E-mail inválido');

  await query('delete from password_resets where expires_at < now()');
  const [user] = await query('select id, username from users where email = $1', [email]);
  if (user) {
    const [recent] = await query(
      'select 1 as n from password_resets where user_id = $1 and created_at > now() - make_interval(secs => $2::double precision) limit 1',
      [user.id, RESET_COOLDOWN_S],
    );
    if (!recent) {
      const token = crypto.randomBytes(32).toString('hex');
      await tx(async c => {
        await c.query('delete from password_resets where user_id = $1', [user.id]);
        await c.query(
          'insert into password_resets (token_hash, user_id, expires_at) values ($1, $2, now() + make_interval(mins => $3::int))',
          [sha256(token), user.id, RESET_TTL_MIN],
        );
      });
      const base = config.publicUrl || `${req.protocol}://${req.get('host')}`;
      sendResetMail(email, user.username, `${base}/reset-password?token=${token}`).catch(err =>
        console.error('recuperação de senha:', err.message),
      );
    }
  }
  res.json({ ok: true });
});

authRoutes.post('/reset', authLimit, async (req, res) => {
  const token = String(req.body?.token ?? '');
  const password = String(req.body?.password ?? '');
  if (!/^[0-9a-f]{64}$/.test(token)) throw new HttpError(400, 'Link inválido ou expirado');
  if (password.length < 6) throw new HttpError(400, 'A senha precisa de pelo menos 6 caracteres');
  if (password.length > 72) throw new HttpError(400, 'A senha pode ter no máximo 72 caracteres');

  const hash = await bcrypt.hash(password, 10);
  const done = await tx(async c => {
    const { rows } = await c.query(
      'delete from password_resets where token_hash = $1 and expires_at > now() returning user_id',
      [sha256(token)],
    );
    if (!rows.length) return false;
    await c.query('update users set password_hash = $2, password_changed_at = now() where id = $1', [rows[0].user_id, hash]);
    forgetPasswordChange(rows[0].user_id);
    await c.query('delete from password_resets where user_id = $1', [rows[0].user_id]);
    return true;
  });
  if (!done) throw new HttpError(400, 'Link inválido ou expirado');
  res.json({ ok: true });
});
