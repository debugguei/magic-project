import { Router } from 'express';
import { query } from '../db.js';
import { HttpError, safeId } from '../auth.js';
import { cleanCard, loadCollection, workerDataToMtgCard } from '../cards.js';
import { pricesFor, usdToBrl } from '../prices.js';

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

// Valor estimado da coleção (preços do Scryfall; real = conversão do dólar)
collectionRoutes.get('/prices', async (req, res) => {
  const rows = await query(
    `select card_id, card, scan_id, quantity from collection_cards where user_id = $1`,
    [req.userId],
  );
  const byId = new Map();
  for (const r of rows) {
    const c = r.scan_id ? workerDataToMtgCard(r.card, r.card_id) : { ...r.card, id: r.card_id };
    const prev = byId.get(r.card_id);
    if (prev) prev.quantity += r.quantity;
    else byId.set(r.card_id, { id: r.card_id, scryfallId: r.card?.scryfallId, name: c.name, set: c.set, number: c.number, quantity: r.quantity });
  }
  const cards = [...byId.values()];
  const [prices, rate] = await Promise.all([pricesFor(cards), usdToBrl()]);

  const out = {};
  let totalUsd = 0;
  let priced = 0;
  for (const c of cards) {
    const p = prices[c.id];
    if (!p) continue;
    priced += 1;
    out[c.id] = { usd: p.usd, eur: p.eur, brl: p.usd != null && rate ? Math.round(p.usd * rate * 100) / 100 : null };
    totalUsd += (p.usd ?? 0) * c.quantity;
  }
  res.json({
    rate,
    prices: out,
    totalUsd: Math.round(totalUsd * 100) / 100,
    totalBrl: rate ? Math.round(totalUsd * rate * 100) / 100 : null,
    priced,
    missing: cards.length - priced,
  });
});

// Troca a imagem (outra impressão da carta). Só aceita imagens do Scryfall.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
collectionRoutes.patch('/:id/image', async (req, res) => {
  const id = safeId(req.params.id);
  if (!id) throw new HttpError(400, 'Id inválido');
  const b = req.body ?? {};
  const imageUrl = String(b.imageUrl ?? '');
  if (imageUrl.length > 400 || !/^https:\/\/cards\.scryfall\.io\/[\w\-./?=&%]+$/.test(imageUrl)) {
    throw new HttpError(400, 'Imagem inválida');
  }
  const patch = { imageUrl, image_url: imageUrl };
  const set = String(b.set ?? '').trim().slice(0, 12).toUpperCase();
  const number = String(b.number ?? '').trim().slice(0, 12);
  if (set) Object.assign(patch, { set, edition: set });
  if (number) Object.assign(patch, { number, collector_number: number });
  if (b.scryfallId && UUID.test(String(b.scryfallId))) patch.scryfallId = String(b.scryfallId);

  const rows = await query(
    `update collection_cards set card = card || $3::jsonb, updated_at = now()
      where user_id = $1 and card_id = $2 returning id`,
    [req.userId, id, JSON.stringify(patch)],
  );
  if (!rows.length) throw new HttpError(404, 'Essa carta não está na sua coleção');
  res.json({ ok: true, ...patch });
});

// Tira a carta da coleção (todas as cópias)
collectionRoutes.delete('/:id', async (req, res) => {
  const id = safeId(req.params.id);
  if (!id) throw new HttpError(400, 'Id inválido');
  const rows = await query('delete from collection_cards where user_id = $1 and card_id = $2 returning id', [req.userId, id]);
  if (!rows.length) throw new HttpError(404, 'Essa carta não está na sua coleção');
  res.json({ ok: true, removed: rows.length });
});
