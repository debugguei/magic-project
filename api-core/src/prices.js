import { scryfallPost } from './scryfall.js';

// Preço vem do Scryfall (campo "prices", em dólar). O real é uma conversão estimada.
const TTL_MS = 6 * 60 * 60 * 1000;
const RATE_TTL_MS = 12 * 60 * 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const cache = new Map(); // chave -> { at, price }
const rate = { at: 0, value: null };

function identifierFor(c) {
  if (c.scryfallId && UUID.test(c.scryfallId)) return { id: c.scryfallId };
  if (UUID.test(c.id)) return { id: c.id };
  if (c.set && c.number) return { set: String(c.set).toLowerCase(), collector_number: String(c.number) };
  if (c.name) return { name: String(c.name) };
  return null;
}

function keyOf(ident) {
  return ident.id ?? (ident.set ? `${ident.set}:${ident.collector_number}` : `n:${ident.name.toLowerCase()}`);
}

function toPrice(p) {
  const n = v => (v == null || v === '' ? null : Number(v));
  const usd = n(p?.usd) ?? n(p?.usd_foil) ?? n(p?.usd_etched);
  const eur = n(p?.eur) ?? n(p?.eur_foil);
  return usd == null && eur == null ? null : { usd, eur };
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

const RATE_SOURCES = [
  async () => (await fetchJson('https://api.frankfurter.dev/v1/latest?base=USD&symbols=BRL')).rates.BRL,
  async () => (await fetchJson('https://api.frankfurter.app/latest?from=USD&to=BRL')).rates.BRL,
  async () => Number((await fetchJson('https://economia.awesomeapi.com.br/json/last/USD-BRL')).USDBRL.bid),
];

export async function usdToBrl() {
  if (rate.value && Date.now() - rate.at < RATE_TTL_MS) return rate.value;
  for (const get of RATE_SOURCES) {
    try {
      const v = Number(await get());
      if (v > 0) {
        rate.value = v;
        rate.at = Date.now();
        return v;
      }
    } catch {
      // tenta a próxima fonte
    }
  }
  return rate.value; // última conhecida, ou null
}

// cards: [{ id, scryfallId?, set?, number?, name? }] -> { [id]: { usd, eur } }
export async function pricesFor(cards) {
  const out = {};
  const todo = new Map(); // chave -> { ident, ids: [] }
  const now = Date.now();

  for (const c of cards) {
    const ident = identifierFor(c);
    if (!ident) continue;
    const key = keyOf(ident);
    const hit = cache.get(key);
    if (hit && now - hit.at < TTL_MS) {
      if (hit.price) out[c.id] = hit.price;
      continue;
    }
    if (!todo.has(key)) todo.set(key, { ident, ids: [] });
    todo.get(key).ids.push(c.id);
  }

  const entries = [...todo.entries()];
  for (let i = 0; i < entries.length; i += 75) {
    const chunk = entries.slice(i, i + 75);
    let data = [];
    try {
      data = (await scryfallPost('/cards/collection', { identifiers: chunk.map(([, v]) => v.ident) })).data ?? [];
    } catch (err) {
      console.error('preços:', err.message);
      continue;
    }
    const byId = new Map();
    const bySet = new Map();
    const byName = new Map();
    for (const s of data) {
      byId.set(s.id, s);
      bySet.set(`${s.set}:${s.collector_number}`, s);
      byName.set(`n:${String(s.name).toLowerCase()}`, s);
    }
    for (const [key, { ident, ids }] of chunk) {
      const s = ident.id ? byId.get(ident.id) : ident.set ? bySet.get(key) : byName.get(key);
      const price = s ? toPrice(s.prices) : null;
      cache.set(key, { at: now, price });
      if (price) for (const id of ids) out[id] = price;
    }
  }
  return out;
}
