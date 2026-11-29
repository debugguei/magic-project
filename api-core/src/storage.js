import crypto from 'node:crypto';
import { config } from './config.js';
import { query } from './db.js';

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const UPLOAD_TTL = 2 * 60 * 60;

const sign = (kind, scanId, exp) =>
  crypto.createHmac('sha256', config.jwtSecret).update(`${kind}:${scanId}:${exp}`).digest('base64url');

export function verifySignature(kind, scanId, exp, sig) {
  const e = Number(exp);
  if (!Number.isInteger(e) || e < Math.floor(Date.now() / 1000) || typeof sig !== 'string') return false;
  const want = Buffer.from(sign(kind, scanId, e));
  const got = Buffer.from(sig);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

export const scanIdFromPath = p => /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jpg$/i.exec(p ?? '')?.[1];

function publicBase(req) {
  if (config.publicUrl) return config.publicUrl;
  if (req) return `${req.protocol}://${req.host}`;
  return `http://localhost:${config.port}`;
}

function signedUrl(kind, scanId, ttl, req) {
  const exp = Math.floor(Date.now() / 1000) + ttl;
  return `${publicBase(req)}/api/images/${scanId}?exp=${exp}&sig=${sign(kind, scanId, exp)}`;
}

export function signedUploadUrl(path, req) {
  return signedUrl('put', scanIdFromPath(path), UPLOAD_TTL, req);
}

export async function signedReadUrl(path, expiresIn = 3600) {
  const scanId = scanIdFromPath(path);
  if (!scanId) throw new Error('image_path inválido');
  return signedUrl('get', scanId, expiresIn);
}

export async function saveImage(scanId, data, contentType) {
  await query(
    `insert into scan_images (scan_id, content_type, data) values ($1, $2, $3)
     on conflict (scan_id) do update set content_type = excluded.content_type, data = excluded.data, created_at = now()`,
    [scanId, contentType, data],
  );
}

export async function loadImage(scanId) {
  const [row] = await query('select content_type, data from scan_images where scan_id = $1', [scanId]);
  return row;
}

export async function objectExists(path) {
  const scanId = scanIdFromPath(path);
  if (!scanId) return false;
  const rows = await query('select 1 from scan_images where scan_id = $1', [scanId]);
  return rows.length > 0;
}
