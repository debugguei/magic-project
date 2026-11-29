import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { query, tx } from '../db.js';
import { HttpError, safeId } from '../auth.js';
import { cleanCard } from '../cards.js';

export const deckRoutes = Router();

const toDeck = r => ({ id: r.id, name: r.name, format: r.format, commander: r.commander ?? undefined, cards: r.cards ?? [] });

function mergeCards(deckCards, incoming) {
  const cards = [...deckCards];
  for (const raw of incoming) {
    const card = cleanCard(raw);
    if (!card.id || !card.name) continue;
    const qty = Number(raw.quantity) > 0 ? Number(raw.quantity) : 1;
    const found = cards.find(c => c.id === card.id);
    if (found) found.quantity = (found.quantity || 1) + qty;
    else cards.push({ ...card, quantity: qty });
  }
  return cards;
}

async function addToDeck(userId, deckIdRaw, incoming) {
  const deckId = safeId(deckIdRaw);
  if (!deckId) throw new HttpError(400, 'Id de deck inválido');
  return tx(async client => {
    const { rows } = await client.query('select * from decks where user_id = $1 and id = $2 for update', [userId, deckId]);
    if (!rows[0]) throw new HttpError(404, 'Deck não encontrado');
    const cards = mergeCards(rows[0].cards ?? [], incoming);
    const upd = await client.query(
      'update decks set cards = $3, updated_at = now() where user_id = $1 and id = $2 returning *',
      [userId, deckId, JSON.stringify(cards)],
    );
    return toDeck(upd.rows[0]);
  });
}

deckRoutes.get('/', async (req, res) => {
  const rows = await query('select * from decks where user_id = $1 order by created_at', [req.userId]);
  res.json(rows.map(toDeck));
});

deckRoutes.post('/', async (req, res) => {
  const name = String(req.body?.name ?? '').trim().slice(0, 60);
  if (!name) throw new HttpError(400, 'Deck precisa de nome');
  const id = safeId(req.body?.id) ?? randomUUID();
  const cards = mergeCards([], Array.isArray(req.body?.cards) ? req.body.cards : []);
  const commander = req.body?.commander ? cleanCard(req.body.commander) : null;
  try {
    const [row] = await query(
      `insert into decks (user_id, id, name, format, commander, cards)
       values ($1, $2, $3, $4, $5, $6) returning *`,
      [req.userId, id, name, String(req.body?.format ?? 'Commander').slice(0, 40), commander, JSON.stringify(cards)],
    );
    res.status(201).json(toDeck(row));
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, 'Já existe um deck com esse id');
    throw err;
  }
});

deckRoutes.post('/:id/cards', async (req, res) => {
  res.json(await addToDeck(req.userId, req.params.id, [{ ...req.body, quantity: 1 }]));
});

deckRoutes.post('/:id/cards/bulk', async (req, res) => {
  const cards = Array.isArray(req.body?.cards) ? req.body.cards.slice(0, 200) : [];
  if (!cards.length) throw new HttpError(400, 'Mande { cards: [...] }');
  res.json(await addToDeck(req.userId, req.params.id, cards));
});
