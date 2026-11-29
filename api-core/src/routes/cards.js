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

cardRoutes.get('/:id', async (req, res) => {
  const card = await scryfallGet(`/cards/${encodeURIComponent(req.params.id)}`);
  if (!card) return res.status(404).json({ error: 'Carta não encontrada' });
  res.json(scryfallToMtgCard(card));
});
