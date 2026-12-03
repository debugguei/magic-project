import { Router } from 'express';
import { scryfallGet, scryfallToMtgCard } from '../scryfall.js';
import { addPt, ptForCardIds } from '../translate.js';

export const cardRoutes = Router();

const COLORS = new Set(['W', 'U', 'B', 'R', 'G', 'C']);
const FORMATS = new Set(['standard', 'pioneer', 'modern', 'legacy', 'vintage', 'commander', 'pauper', 'historic', 'brawl', 'oathbreaker', 'explorer', 'alchemy', 'premodern', 'duel', 'penny']);
const TYPES = new Set(['creature', 'instant', 'sorcery', 'artifact', 'enchantment', 'planeswalker', 'land', 'battle', 'legendary']);
const RARITIES = { common: 'c', uncommon: 'u', rare: 'r', mythic: 'm' };
const SET_CODE = /^[a-z0-9]{2,6}$/i;
const list = v => String(v ?? '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
const lastWord = (v, ok) => list(v).filter(x => ok.has(x));

function buildQuery(req) {
  const parts = [];
  const q = String(req.query.q ?? '').replace(/[()]/g, ' ').trim().slice(0, 100);
  if (q) parts.push(q);

  const colors = [...new Set(String(req.query.colors ?? req.query.color ?? '').toUpperCase().split('').filter(c => COLORS.has(c)))];
  if (colors.length) parts.push(`c:${colors.join('').toLowerCase()}`);

  const format = lastWord(req.query.format, FORMATS)[0];
  if (format) parts.push(`f:${format}`);

  const types = lastWord(req.query.type, TYPES);
  if (types.length) parts.push(`(${types.map(t => `t:${t}`).join(' or ')})`);

  const cmc = String(req.query.cmc ?? '').trim();
  if (/^\d{1,2}\+$/.test(cmc)) parts.push(`mv>=${parseInt(cmc, 10)}`);
  else if (/^\d{1,2}$/.test(cmc)) parts.push(`mv=${parseInt(cmc, 10)}`);

  const set = String(req.query.set ?? '').trim();
  if (SET_CODE.test(set)) parts.push(`set:${set.toLowerCase()}`);

  const rars = list(req.query.rarity).filter(r => RARITIES[r]);
  if (rars.length) parts.push(`(${rars.map(r => `r:${RARITIES[r]}`).join(' or ')})`);

  return parts;
}

cardRoutes.get('/search', async (req, res) => {
  const parts = buildQuery(req);
  if (!parts.length) return res.json([]);
  const prints = req.query.prints === '1';
  const base = `unique=${prints ? 'prints' : 'cards'}&order=${prints ? 'released&dir=desc' : 'name'}`;

  let result = await scryfallGet(`/cards/search?q=${encodeURIComponent(parts.join(' '))}&${base}`);
  if (!result?.data?.length && String(req.query.q ?? '').trim()) {

    const alt = [...parts, 'lang:pt'];
    result = await scryfallGet(`/cards/search?q=${encodeURIComponent(alt.join(' '))}&include_multilingual=true&${base}`);
  }
  const cards = (result?.data ?? []).slice(0, prints ? 120 : 60).map(scryfallToMtgCard);
  res.json(await addPt(cards));
});

let setsCache = { at: 0, body: [] };
cardRoutes.get('/sets', async (req, res) => {
  if (Date.now() - setsCache.at > 12 * 60 * 60 * 1000) {
    const r = await scryfallGet('/sets');
    const skip = new Set(['token', 'memorabilia', 'minigame', 'vanguard', 'planechase', 'archenemy', 'treasure_chest']);
    setsCache = {
      at: Date.now(),
      body: (r?.data ?? [])
        .filter(s => !skip.has(s.set_type) && !s.digital)
        .sort((a, b) => String(b.released_at).localeCompare(String(a.released_at)))
        .map(s => ({ code: s.code, name: s.name, released: s.released_at, icon: s.icon_svg_uri })),
    };
  }
  res.json(setsCache.body);
});

cardRoutes.get('/pt', async (req, res) => {
  const ids = String(req.query.ids ?? '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 150);
  res.json(await ptForCardIds(ids));
});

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
  res.json((await addPt([scryfallToMtgCard(card)]))[0]);
});
