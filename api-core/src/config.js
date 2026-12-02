import 'dotenv/config';

function need(key, def) {
  const v = process.env[key] ?? def;
  if (v === undefined || v === '') throw new Error(`Falta ${key} no .env do api-core`);
  return v;
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: need('DATABASE_URL'),
  databaseSsl: (process.env.DATABASE_SSL ?? 'true') !== 'false',
  publicUrl: (process.env.PUBLIC_URL ?? '').replace(/\/+$/, ''),
  rabbitUrl: need('RABBITMQ_URL', 'amqp://localhost'),
  queue: process.env.QUEUE ?? 'scans',
  jwtSecret: need('JWT_SECRET'),
  corsOrigins: process.env.CORS_ORIGINS ?? '*',
  adminEmail: (process.env.ADMIN_EMAIL ?? '').trim().toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD ?? '',
  brevoApiKey: (process.env.BREVO_API_KEY ?? '').trim(),
  mailFrom: (process.env.MAIL_FROM ?? '').trim(),
  mailFromName: (process.env.MAIL_FROM_NAME ?? 'Grimório').trim() || 'Grimório',
  adminUsername: (process.env.ADMIN_USERNAME ?? 'admin').trim() || 'admin',
};
