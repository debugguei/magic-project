import { Router } from 'express';
import { query } from '../db.js';
import { queueStats } from '../queue.js';

export const adminRoutes = Router();

adminRoutes.get('/overview', async (req, res) => {
  const [totals] = await query(
    `select (select count(*)::int from users) as users,
            (select count(*)::int from scans) as scans,
            (select count(*)::int from collection_cards) as cards,
            (select count(*)::int from posts) as posts`,
  );
  const byStatus = await query('select status, count(*)::int as n from scans group by status order by status');
  const [rate] = await query(
    `select count(*) filter (where status = 'DONE' and updated_at > now() - interval '1 minute')::int as done_1m,
            count(*) filter (where status = 'DONE' and updated_at > now() - interval '5 minutes')::int as done_5m,
            count(*) filter (where status = 'DONE' and updated_at > now() - interval '1 hour')::int as done_1h,
            coalesce(round((avg(extract(epoch from (updated_at - created_at)))
              filter (where status = 'DONE' and updated_at > now() - interval '1 hour'))::numeric, 1), 0)::float as avg_seconds
       from scans`,
  );
  const recent = await query(
    `select s.id, s.status, s.attempts, s.created_at, s.updated_at, u.username,
            s.result->>'name' as card_name, s.error_msg
       from scans s join users u on u.id = s.user_id
      order by s.created_at desc limit 12`,
  );
  const users = await query(
    `select u.username, u.email, u.is_admin, u.created_at,
            (select count(*)::int from scans s where s.user_id = u.id) as scans
       from users u order by u.created_at desc limit 20`,
  );
  res.json({ totals, byStatus, rate, queue: await queueStats(), recent, users, serverTime: new Date().toISOString() });
});
