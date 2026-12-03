import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import { config } from './config.js';
import { pool } from './db.js';
import { queueHealth } from './queue.js';
import { HttpError, requireAdmin, requireAuth } from './auth.js';
import { ensureAdmin, migrate } from './migrate.js';
import { authRoutes } from './routes/auth.js';
import { cardRoutes } from './routes/cards.js';
import { profileRoutes } from './routes/profile.js';
import { collectionRoutes } from './routes/collection.js';
import { deckRoutes } from './routes/decks.js';
import { scanRoutes } from './routes/scans.js';
import { imageRoutes } from './routes/images.js';
import { socialRoutes } from './routes/social.js';
import { adminRoutes } from './routes/admin.js';
import { rateLimit, securityHeaders } from './security.js';

const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
app.use(securityHeaders);
if (config.jwtSecret.length < 32) console.warn('JWT_SECRET curto: use pelo menos 32 caracteres aleatórios');
if (config.corsOrigins === '*') console.warn('CORS_ORIGINS=* aceita qualquer site: em produção liste só os endereços do app');
try {
  const { default: compression } = await import('compression');
  app.use(compression());
} catch {
  console.warn('compression não instalada (rode npm install): respostas sem gzip');
}
app.use(cors({ origin: config.corsOrigins === '*' ? true : config.corsOrigins.split(',').map(s => s.trim()) }));
app.use(express.json({ limit: '1mb' }));

const api = express.Router();

api.get('/health', async (req, res) => {
  const db = await pool.query('select 1').then(() => ({ ok: true }), err => ({ ok: false, error: err.message }));
  const rabbit = await queueHealth();
  res.status(db.ok && rabbit.ok ? 200 : 503).json({ ok: db.ok && rabbit.ok, db, rabbit });
});
api.use(rateLimit({ windowMs: 60 * 1000, max: 600 }));
api.use('/auth', authRoutes);
api.use('/cards', cardRoutes);
api.use('/images', imageRoutes);

api.use(requireAuth);
api.use('/profile', profileRoutes);
api.use('/collection', collectionRoutes);
api.use('/decks', deckRoutes);
api.use('/scans', scanRoutes);
api.use('/admin', requireAdmin, adminRoutes);
api.use('/', socialRoutes);

app.use('/api', api);

const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const indexHtml = path.join(publicDir, 'index.html');
if (fs.existsSync(indexHtml)) {
  app.use(express.static(publicDir, { index: false, maxAge: '7d' }));
  app.use((req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method) || req.path.startsWith('/api')) return next();
    res.set('Cache-Control', 'no-cache').sendFile(indexHtml);
  });
}

app.use((req, res) => res.status(404).json({ error: `Rota não existe: ${req.method} ${req.path}` }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Arquivo grande demais' });

  if (err.code === '42P01') {
    return res.status(503).json({ error: 'Tabelas não existem: rode infra/schema.sql no SQL Editor do Neon' });
  }
  if (['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT'].includes(err.code)) {
    console.error('Serviço externo:', err.message);
    return res.status(503).json({ error: 'Banco ou RabbitMQ fora do ar: veja /api/health' });
  }

  console.error(err);
  res.status(500).json({ error: 'Erro interno' });
});

try {
  await migrate();
  await ensureAdmin();
} catch (err) {
  console.error('Não consegui preparar o banco:', err.message);
}

app.listen(config.port, '0.0.0.0', () => {
  console.log(`api-core em http://localhost:${config.port}/api  (fila ${config.queue})`);
  console.log(fs.existsSync(indexHtml) ? `site em http://localhost:${config.port}/` : 'sem site (api-core/public vazio)');
});
