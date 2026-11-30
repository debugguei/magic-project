import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query } from '../db.js';
import { HttpError, signToken, toHandle } from '../auth.js';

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
  return { email, password };
}

authRoutes.post('/register', async (req, res) => {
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

authRoutes.post('/login', async (req, res) => {
  const { email, password } = readCredentials(req.body);
  const [user] = await query('select * from users where email = $1', [email]);
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    throw new HttpError(401, 'E-mail ou senha errados');
  }
  const profile = publicProfile(user);
  res.json({ token: signToken(profile), user: profile });
});
