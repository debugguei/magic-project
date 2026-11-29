import jwt from 'jsonwebtoken';
import { config } from './config.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function signToken(user) {
  return jwt.sign({ sub: user.id, username: user.username }, config.jwtSecret, { expiresIn: '7d' });
}

export function requireAuth(req, res, next) {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(new HttpError(401, 'Faça login'));
  try {
    req.userId = jwt.verify(token, config.jwtSecret).sub;
    next();
  } catch {
    next(new HttpError(401, 'Token inválido ou expirado'));
  }
}

export function toHandle(username) {
  return `@${username.toLowerCase().replace(/[^a-z0-9_]/g, '') || 'player'}`;
}

export function safeId(value) {
  const v = String(value ?? '').trim();
  return /^[\w.-]{1,100}$/.test(v) ? v : null;
}
