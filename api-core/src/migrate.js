import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { pool } from './db.js';
import { config } from './config.js';
import { toHandle } from './auth.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_FILES = [
  path.resolve(here, '..', 'schema.sql'),
  path.resolve(here, '..', '..', 'infra', 'schema.sql'),
];
const LOCK_KEY = 727001;

export async function migrate() {
  const file = SCHEMA_FILES.find(f => fs.existsSync(f));
  if (!file) {
    console.warn('schema.sql não encontrado: as tabelas não foram conferidas');
    return;
  }
  const client = await pool.connect();
  try {
    await client.query('select pg_advisory_lock($1)', [LOCK_KEY]);
    await client.query(fs.readFileSync(file, 'utf8'));
    console.log('banco: tabelas conferidas');
  } finally {
    await client.query('select pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => {});
    client.release();
  }
}

export async function ensureAdmin() {
  if (!config.adminEmail || !config.adminPassword) return;
  const hash = await bcrypt.hash(config.adminPassword, 10);
  await pool.query(
    `insert into users (email, username, handle, password_hash, is_admin)
     values ($1, $2, $3, $4, true)
     on conflict (email) do update set password_hash = excluded.password_hash, is_admin = true`,
    [config.adminEmail, config.adminUsername, toHandle(config.adminUsername), hash],
  );
  console.log(`admin: ${config.adminEmail}`);
}
