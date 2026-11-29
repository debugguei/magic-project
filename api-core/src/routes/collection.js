import { Router } from 'express';
import { query } from '../db.js';
import { HttpError, safeId } from '../auth.js';
import { cleanCard, loadCollection } from '../cards.js';

export const collectionRoutes = Router();

async function addCard(userId, rawCard, qty = 1) {
  const card = cleanCard(rawCard);
  const id = safeId(card.id);
  if (!id || !card.name) throw new HttpError(400, 'Carta precisa de id e name');
  const [row] = await query(
    `insert into collection_cards (user_id, card_id, card, quantity)
     values ($1, $2, $3, $4)
     on conflict (user_id, card_id) where scan_id is null
     do update set quantity = collection_cards.quantity + excluded.quantity, updated_at = now()
     returning card, quantity`,
    [userId, id, card, qty],
  );
  return { ...row.card, id, quantity: row.quantity };
}

collectionRoutes.get('/', async (req, res) => {
  res.json(await loadCollection(req.userId));
});

collectionRoutes.post('/', async (req, res) => {
  res.status(201).json(await addCard(req.userId, req.body, 1));
});

collectionRoutes.post('/bulk', async (req, res) => {
  const cards = Array.isArray(req.body?.cards) ? req.body.cards.slice(0, 200) : [];
  if (!cards.length) throw new HttpError(400, 'Mande { cards: [...] }');
  for (const c of cards) await addCard(req.userId, c, 1);
  res.status(201).json(await loadCollection(req.userId));
});
