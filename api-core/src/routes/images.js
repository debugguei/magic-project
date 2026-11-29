import express, { Router } from 'express';
import { query } from '../db.js';
import { HttpError } from '../auth.js';
import { MAX_IMAGE_BYTES, loadImage, saveImage, verifySignature } from '../storage.js';

export const imageRoutes = Router();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function checked(req, kind) {
  const id = req.params.id;
  if (!UUID.test(id) || !verifySignature(kind, id, req.query.exp, req.query.sig)) {
    throw new HttpError(403, 'Link da foto inválido ou expirado');
  }
  return id;
}

imageRoutes.put(
  '/:id',
  express.raw({ type: () => true, limit: MAX_IMAGE_BYTES }),
  async (req, res) => {
    const id = checked(req, 'put');
    const type = (req.get('content-type') ?? 'image/jpeg').split(';')[0].trim().toLowerCase();
    if (!TYPES.has(type)) throw new HttpError(415, 'Envie a foto como JPEG, PNG ou WebP');
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new HttpError(400, 'Foto vazia');

    const [scan] = await query('select status from scans where id = $1', [id]);
    if (!scan) throw new HttpError(404, 'Scan não encontrado');
    if (scan.status !== 'PENDING') throw new HttpError(409, 'Esse scan já foi enviado');

    await saveImage(id, req.body, type);
    res.status(200).json({ ok: true, bytes: req.body.length });
  },
);

imageRoutes.get('/:id', async (req, res) => {
  const id = checked(req, 'get');
  const img = await loadImage(id);
  if (!img) throw new HttpError(404, 'Foto não encontrada');
  res.set('Cache-Control', 'private, max-age=3600').type(img.content_type).send(img.data);
});
