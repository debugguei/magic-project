import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query } from '../db.js';
import { HttpError, forgetPasswordChange, signToken } from '../auth.js';
import { rateLimit } from '../security.js';
import { countCards } from '../cards.js';
import { publicProfile } from './auth.js';

export const profileRoutes = Router();

async function counts(userId) {
  const [totalCards, [d]] = await Promise.all([
    countCards(userId),
    query('select count(*)::int as n from decks where user_id = $1', [userId]),
  ]);
  return { totalCards, totalDecks: d.n };
}

async function respond(res, user) {
  if (!user) throw new HttpError(404, 'Usuário não encontrado');
  res.json(publicProfile(user, await counts(user.id)));
}

profileRoutes.get('/', async (req, res) => {
  const [user] = await query('select * from users where id = $1', [req.userId]);
  await respond(res, user);
});

profileRoutes.patch('/username', async (req, res) => {
  const username = String(req.body?.username ?? '').trim().slice(0, 40);
  if (!username) throw new HttpError(400, 'Nome vazio');
  const [user] = await query(
    'update users set username = $2 where id = $1 returning *',
    [req.userId, username],
  );
  await respond(res, user);
});

profileRoutes.patch('/', async (req, res) => {
  const favoriteFormat = String(req.body?.favoriteFormat ?? '').trim().slice(0, 40);
  if (!favoriteFormat) throw new HttpError(400, 'Nada pra atualizar');
  const [user] = await query('update users set favorite_format = $2 where id = $1 returning *', [req.userId, favoriteFormat]);
  await respond(res, user);
});

async function checkPassword(userId, password) {
  const [u] = await query('select password_hash from users where id = $1', [userId]);
  if (!u || !(await bcrypt.compare(String(password ?? ''), u.password_hash))) {
    throw new HttpError(401, 'Senha atual errada');
  }
}

profileRoutes.patch('/handle', async (req, res) => {
  const raw = String(req.body?.handle ?? '').trim().replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_]{3,30}$/.test(raw)) throw new HttpError(400, 'Use de 3 a 30 letras minúsculas, números ou _');
  const handle = `@${raw}`;
  const taken = await query('select 1 from users where handle = $1 and id <> $2 limit 1', [handle, req.userId]);
  if (taken.length) throw new HttpError(409, 'Esse @ já está em uso');
  const [user] = await query('update users set handle = $2 where id = $1 returning *', [req.userId, handle]);
  await respond(res, user);
});

profileRoutes.patch('/email', async (req, res) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'E-mail inválido');
  await checkPassword(req.userId, req.body?.password);
  try {
    const [user] = await query('update users set email = $2 where id = $1 returning *', [req.userId, email]);
    await respond(res, user);
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, 'Esse e-mail já tem conta');
    throw err;
  }
});

profileRoutes.post('/password', rateLimit({ windowMs: 15 * 60 * 1000, max: 10 }), async (req, res) => {
  const next = String(req.body?.newPassword ?? '');
  if (next.length < 6) throw new HttpError(400, 'A senha nova precisa de pelo menos 6 caracteres');
  if (next.length > 72) throw new HttpError(400, 'A senha nova pode ter no máximo 72 caracteres');
  await checkPassword(req.userId, req.body?.currentPassword);
  const [u] = await query('update users set password_hash = $2, password_changed_at = now() where id = $1 returning id, username', [req.userId, await bcrypt.hash(next, 10)]);
  forgetPasswordChange(req.userId);
  res.json({ ok: true, token: signToken(u) });
});
