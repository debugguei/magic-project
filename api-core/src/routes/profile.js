import { Router } from 'express';
import { query } from '../db.js';
import { HttpError, toHandle } from '../auth.js';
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
    'update users set username = $2, handle = $3 where id = $1 returning *',
    [req.userId, username, toHandle(username)],
  );
  await respond(res, user);
});

profileRoutes.patch('/', async (req, res) => {
  const favoriteFormat = String(req.body?.favoriteFormat ?? '').trim().slice(0, 40);
  if (!favoriteFormat) throw new HttpError(400, 'Nada pra atualizar');
  const [user] = await query('update users set favorite_format = $2 where id = $1 returning *', [req.userId, favoriteFormat]);
  await respond(res, user);
});
