import { HttpError } from './auth.js';

export function securityHeaders(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Strict-Transport-Security': 'max-age=15552000; includeSubDomains',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  });
  next();
}

export function rateLimit({ windowMs, max, message = 'Muitas tentativas. Tente de novo em alguns minutos.' }) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip;
    const list = (hits.get(key) ?? []).filter(t => now - t < windowMs);
    list.push(now);
    hits.set(key, list);
    if (hits.size > 10000) {
      for (const [k, v] of hits) if (!v.some(t => now - t < windowMs)) hits.delete(k);
    }
    if (list.length > max) {
      res.set('Retry-After', String(Math.ceil(windowMs / 1000)));
      return next(new HttpError(429, message));
    }
    next();
  };
}
