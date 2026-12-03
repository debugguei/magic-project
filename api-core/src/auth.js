import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { pool } from './db.js';

const changedCache = new Map();
const CHANGED_TTL_MS = 60_000;

export function forgetPasswordChange(userId) {
  changedCache.delete(userId);
}

async function passwordChangedAt(userId) {
  const hit = changedCache.get(userId);
  if (hit && Date.now() - hit.at < CHANGED_TTL_MS) return hit.v;
  const { rows } = await pool.query('select password_changed_at from users where id = $1', [userId]);
  const v = rows[0] ? (rows[0].password_changed_at ? new Date(rows[0].password_changed_at).getTime() : 0) : null;
  changedCache.set(userId, { at: Date.now(), v });
  if (changedCache.size > 5000) changedCache.clear();
  return v;
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function signToken(user) {
  return jwt.sign({ sub: user.id, username: user.username }, config.jwtSecret, { expiresIn: '7d', algorithm: 'HS256' });
}

export async function requireAuth(req, res, next) {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(new HttpError(401, 'Faça login'));
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
  } catch {
    return next(new HttpError(401, 'Token inválido ou expirado'));
  }
  try {
    const changed = await passwordChangedAt(payload.sub);
    if (changed === null || (payload.iat ?? 0) < Math.floor(changed / 1000)) {
      return next(new HttpError(401, 'Sessão encerrada. Entre de novo.'));
    }
    req.userId = payload.sub;
    next();
  } catch (err) {
    next(err);
  }
}

export function toHandle(username) {
  return `@${username.toLowerCase().replace(/[^a-z0-9_]/g, '') || 'player'}`;
}

export function safeId(value) {
  const v = String(value ?? '').trim();
  return /^[\w.-]{1,100}$/.test(v) ? v : null;
}

export async function requireAdmin(req, res, next) {
  try {
    const { rows } = await pool.query('select is_admin from users where id = $1', [req.userId]);
    if (!rows[0]?.is_admin) return next(new HttpError(403, 'Só o administrador acessa isso'));
    next();
  } catch (err) {
    next(err);
  }
}
