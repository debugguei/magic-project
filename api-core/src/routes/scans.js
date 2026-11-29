import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { query } from '../db.js';
import { HttpError, safeId } from '../auth.js';
import { objectExists, signedUploadUrl } from '../storage.js';
import { publishScan } from '../queue.js';

export const scanRoutes = Router();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function ownScan(req) {
  const id = safeId(req.params.id);
  if (!id || !UUID.test(id)) throw new HttpError(404, 'Scan não encontrado');
  const [scan] = await query('select * from scans where id = $1 and user_id = $2', [id, req.userId]);
  if (!scan) throw new HttpError(404, 'Scan não encontrado');
  return scan;
}

scanRoutes.post('/', async (req, res) => {
  const scanId = randomUUID();
  const imagePath = `${req.userId}/${scanId}.jpg`;
  const uploadUrl = signedUploadUrl(imagePath, req);
  await query('insert into scans (id, user_id, image_path) values ($1, $2, $3)', [scanId, req.userId, imagePath]);
  res.status(201).json({ scanId, imagePath, uploadUrl, expiresIn: 7200 });
});

scanRoutes.post('/:id/uploaded', async (req, res) => {
  const scan = await ownScan(req);
  if (scan.status !== 'PENDING') return res.json({ scanId: scan.id, status: scan.status });

  if (!(await objectExists(scan.image_path))) throw new HttpError(409, 'A foto ainda não chegou');

  await publishScan({ scanId: scan.id, userId: scan.user_id, imagePath: scan.image_path });
  await query(`update scans set status = 'QUEUED', updated_at = now() where id = $1 and status = 'PENDING'`, [scan.id]);
  res.status(202).json({ scanId: scan.id, status: 'QUEUED' });
});

scanRoutes.get('/:id', async (req, res) => {
  const scan = await ownScan(req);
  res.json({
    scanId: scan.id,
    status: scan.status,
    card: scan.status === 'DONE' ? scan.result : undefined,
    errorMsg: scan.error_msg ?? undefined,
    createdAt: scan.created_at,
    updatedAt: scan.updated_at,
  });
});
