import { Router } from 'express';
import { scryfallGet, scryfallToMtgCard } from '../scryfall.js';

export const cardRoutes = Router();

const COLORS = new Set(['W', 'U', 'B', 'R', 'G', 'C']);

cardRoutes.get('/search', async (req, res) => {
  const q = String(req.query.q ?? '').trim().slice(0, 100);
  const color = String(req.query.color ?? '').trim().toUpperCase();
  const parts = [];
  if (q) parts.push(q);
  if (COLORS.has(color)) parts.push(`c:${color.toLowerCase()}`);
  if (!parts.length) return res.json([]);

  const result = await scryfallGet(`/cards/search?q=${encodeURIComponent(parts.join(' '))}&order=name`);
  res.json((result?.data ?? []).slice(0, 60).map(scryfallToMtgCard));
});

// Outras impressões (artes) de uma carta, pra trocar a foto
cardRoutes.get('/prints', async (req, res) => {
  const name = String(req.query.name ?? '').replace(/"/g, '').trim().slice(0, 150);
  if (!name) return res.json([]);
  const result = await scryfallGet(`/cards/search?q=${encodeURIComponent(`!"${name}"`)}&unique=prints&order=released&dir=desc`);
  const list = (result?.data ?? []).slice(0, 48).map(c => {
    const img = c.image_uris ?? c.card_faces?.[0]?.image_uris;
    if (!img) return null;
    return {
      id: c.id,
      set: (c.set ?? '').toUpperCase(),
      setName: c.set_name,
      number: c.collector_number,
      artist: c.artist,
      imageUrl: img.normal,
      thumbUrl: img.small,
    };
  });
  res.json(list.filter(Boolean));
});

cardRoutes.get('/:id', async (req, res) => {
  const card = await scryfallGet(`/cards/${encodeURIComponent(req.params.id)}`);
  if (!card) return res.status(404).json({ error: 'Carta não encontrada' });
  res.json(scryfallToMtgCard(card));
});
