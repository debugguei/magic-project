import { scryfallGet, scryfallPost } from './scryfall.js';

const TTL_MS = 24 * 60 * 60 * 1000;
const ptCache = new Map();
const oracleOfId = new Map();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fresh(hit) {
  return hit && Date.now() - hit.at < TTL_MS;
}

function toPt(c) {
  const f = c.card_faces?.[0];
  const name = c.printed_name ?? f?.printed_name;
  if (!name) return null;
  return {
    name,
    type: c.printed_type_line ?? f?.printed_type_line ?? null,
    text: c.printed_text ?? f?.printed_text ?? null,
  };
}

export async function ptFor(oracleIds) {
  const ids = [...new Set(oracleIds.filter(i => UUID.test(i ?? '')))];
  const missing = ids.filter(i => !fresh(ptCache.get(i)));
  for (let i = 0; i < missing.length; i += 12) {
    const chunk = missing.slice(i, i + 12);
    const q = `(${chunk.map(o => `oracleid:${o}`).join(' or ')}) lang:pt`;
    let data = [];
    try {
      const res = await scryfallGet(
        `/cards/search?q=${encodeURIComponent(q)}&include_multilingual=true&unique=prints&order=released&dir=desc`,
      );
      data = res?.data ?? [];
    } catch {
      continue;
    }
    const found = new Map();
    for (const c of data) {
      const o = c.oracle_id ?? c.card_faces?.[0]?.oracle_id;
      if (!o || found.has(o)) continue;
      const pt = toPt(c);
      if (pt) found.set(o, pt);
    }
    for (const o of chunk) ptCache.set(o, { at: Date.now(), v: found.get(o) ?? null });
  }
  const out = {};
  for (const i of ids) {
    const hit = ptCache.get(i);
    if (hit?.v) out[i] = hit.v;
  }
  return out;
}

export async function ptForCardIds(cardIds) {
  const ids = [...new Set(cardIds.filter(i => UUID.test(i ?? '')))].slice(0, 150);
  const need = ids.filter(i => !oracleOfId.has(i));
  for (let i = 0; i < need.length; i += 75) {
    const chunk = need.slice(i, i + 75);
    try {
      const res = await scryfallPost('/cards/collection', { identifiers: chunk.map(id => ({ id })) });
      for (const c of res?.data ?? []) oracleOfId.set(c.id, c.oracle_id ?? c.card_faces?.[0]?.oracle_id ?? null);
    } catch {
      break;
    }
  }
  const pt = await ptFor(ids.map(i => oracleOfId.get(i)).filter(Boolean));
  const out = {};
  for (const id of ids) {
    const o = oracleOfId.get(id);
    if (o && pt[o]) out[id] = pt[o];
  }
  return out;
}

export async function addPt(cards) {
  const map = await ptFor(cards.map(c => c.oracleId).filter(Boolean)).catch(() => ({}));
  return cards.map(c => {
    const t = map[c.oracleId];
    return t ? { ...c, namePt: t.name, typePt: t.type ?? undefined, textPt: t.text ?? undefined } : c;
  });
}
