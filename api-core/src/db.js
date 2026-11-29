import pg from 'pg';
import { config } from './config.js';

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  ssl: config.databaseSsl ? { rejectUnauthorized: false } : false,
  max: 10,
});

export async function query(sql, params = []) {
  const res = await pool.query(sql, params);
  return res.rows;
}

export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export const cursor = {
  encode: obj => (obj ? Buffer.from(JSON.stringify(obj)).toString('base64url') : null),
  decode: str => {
    if (!str) return null;
    try {
      return JSON.parse(Buffer.from(String(str), 'base64url').toString('utf8'));
    } catch {
      return null;
    }
  },
};
