const BASE = 'https://api.scryfall.com';
const GAP_MS = 100;
const CACHE_MS = 24 * 60 * 60 * 1000;

const cache = new Map();
let queue = Promise.resolve();

function throttled(fn) {
  const run = queue.then(fn);
  queue = run.catch(() => {}).then(() => new Promise(r => setTimeout(r, GAP_MS)));
  return run;
}

export async function scryfallGet(path) {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.body;

  const res = await throttled(() =>
    fetch(BASE + path, {
      headers: { 'User-Agent': 'MagicCardsApi/1.0 (projeto academico ESEG)', Accept: 'application/json' },
    }),
  );
  if (res.status === 404) {
    cache.set(path, { at: Date.now(), body: null });
    return null;
  }
  if (!res.ok) throw new Error(`Scryfall respondeu ${res.status}`);
  const body = await res.json();
  cache.set(path, { at: Date.now(), body });
  return body;
}

const SHOWN_FORMATS = new Set(['standard', 'pioneer', 'modern', 'legacy', 'vintage', 'commander', 'pauper']);
const num = v => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
function toPrice(p) {
  const usd = num(p?.usd) ?? num(p?.usd_foil) ?? num(p?.usd_etched);
  const eur = num(p?.eur) ?? num(p?.eur_foil);
  return usd == null && eur == null ? undefined : { usd, eur };
}

const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : '');

export function scryfallToMtgCard(c) {
  const face = c.card_faces?.[0];
  return {
    id: c.id,
    name: c.name,
    multiverseid: c.multiverse_ids?.[0],
    layout: c.layout,
    manaCost: c.mana_cost ?? face?.mana_cost,
    cmc: c.cmc ?? 0,
    colors: c.colors ?? face?.colors ?? [],
    type: c.type_line ?? face?.type_line ?? '',
    rarity: cap(c.rarity),
    text: c.oracle_text ?? face?.oracle_text,
    flavor: c.flavor_text ?? face?.flavor_text,
    artist: c.artist,
    number: c.collector_number,
    power: c.power ?? face?.power,
    toughness: c.toughness ?? face?.toughness,
    imageUrl: c.image_uris?.normal ?? face?.image_uris?.normal,
    set: (c.set ?? '').toUpperCase(),
    setName: c.set_name,
    oracleId: c.oracle_id ?? face?.oracle_id,
    legalities: Object.entries(c.legalities ?? {})
      .filter(([f]) => SHOWN_FORMATS.has(f))
      .map(([format, legality]) => ({ format, legality })),
    price: toPrice(c.prices),
    source: 'scryfall',
  };
}

export async function scryfallPost(path, body) {
  const res = await throttled(() =>
    fetch(BASE + path, {
      method: 'POST',
      headers: {
        'User-Agent': 'MagicCardsApi/1.0 (projeto academico ESEG)',
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    }),
  );
  if (!res.ok) throw new Error(`Scryfall respondeu ${res.status}`);
  return res.json();
}
