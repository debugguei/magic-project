import { query } from './db.js';
import { signedReadUrl } from './storage.js';

export function workerDataToMtgCard(data, cardId) {
  return {
    id: cardId,
    name: data.name ?? data.printed_name ?? '(sem nome)',
    printedName: data.printed_name,
    lang: data.lang ?? data.language?.toLowerCase(),
    manaCost: data.mana_cost,
    cmc: 0,
    type: data.type ?? '',
    rarity: data.rarity ?? '',
    text: data.oracle_text,
    number: data.collector_number,
    set: data.edition ?? '',
    imageUrl: data.image_url,
    source: data.validated ? 'scryfall' : 'ocr',
  };
}

export async function loadCollection(userId) {
  const rows = await query(
    `select card_id, card, quantity, scan_id, image_path
       from collection_cards where user_id = $1 order by created_at`,
    [userId],
  );

  const byId = new Map();
  for (const r of rows) {
    const card = r.scan_id ? workerDataToMtgCard(r.card, r.card_id) : { ...r.card, id: r.card_id };
    const prev = byId.get(r.card_id);
    if (prev) prev.card.quantity += r.quantity;
    else byId.set(r.card_id, { card: { ...card, quantity: r.quantity }, imagePath: r.image_path });
  }

  return Promise.all(
    [...byId.values()].map(async ({ card, imagePath }) => {
      if (!card.imageUrl && imagePath) card.imageUrl = await signedReadUrl(imagePath).catch(() => undefined);
      return card;
    }),
  );
}

export async function countCards(userId) {
  const [r] = await query('select coalesce(sum(quantity), 0)::int as n from collection_cards where user_id = $1', [userId]);
  return r.n;
}

export function cleanCard(c) {
  const pick = [
    'id', 'name', 'multiverseid', 'layout', 'manaCost', 'cmc', 'colors', 'type', 'types', 'subtypes',
    'rarity', 'text', 'flavor', 'artist', 'number', 'power', 'toughness', 'imageUrl', 'set', 'source',
    'setName', 'oracleId', 'legalities',
  ];
  const out = {};
  for (const k of pick) if (c?.[k] !== undefined) out[k] = c[k];
  return out;
}
