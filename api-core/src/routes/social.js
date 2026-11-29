import { Router } from 'express';
import { cursor, query, tx } from '../db.js';
import { HttpError } from '../auth.js';
import { cleanCard } from '../cards.js';

export const socialRoutes = Router();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uuidParam(value, what = 'Post') {
  if (!UUID.test(String(value))) throw new HttpError(404, `${what} não encontrado`);
  return String(value);
}

const toPost = r => ({
  id: r.id,
  author: { id: r.author_id, username: r.username, handle: r.handle },
  text: r.text,
  card: r.card ?? undefined,
  likeCount: r.like_count,
  commentCount: r.comment_count,
  likedByMe: r.liked_by_me ?? false,
  createdAt: r.created_at,
});

const POST_SELECT = `
  select p.*, u.username, u.handle,
         exists(select 1 from likes l where l.post_id = p.id and l.user_id = $1) as liked_by_me
    from posts p join users u on u.id = p.author_id`;

async function page(req, whereSql, whereParams) {
  const limit = Math.min(Number(req.query.limit) || 20, 50);
  const c = cursor.decode(req.query.cursor);
  const params = [req.userId, ...whereParams];
  let sql = `${POST_SELECT} where ${whereSql}`;
  if (c?.t && c?.id) {
    params.push(c.t, c.id);
    sql += ` and (p.created_at, p.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`;
  }
  params.push(limit + 1);
  sql += ` order by p.created_at desc, p.id desc limit $${params.length}`;
  const rows = await query(sql, params);
  const more = rows.length > limit;
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return {
    posts: items.map(toPost),
    nextCursor: more && last ? cursor.encode({ t: last.created_at.toISOString(), id: last.id }) : null,
  };
}

async function getPost(userId, postId) {
  const [row] = await query(`${POST_SELECT} where p.id = $2`, [userId, postId]);
  if (!row) throw new HttpError(404, 'Post não encontrado');
  return toPost(row);
}

socialRoutes.post('/posts', async (req, res) => {
  const text = String(req.body?.text ?? '').trim().slice(0, 1000);
  if (!text) throw new HttpError(400, 'Post vazio');
  const card = req.body?.card ? cleanCard(req.body.card) : null;
  const [row] = await query('insert into posts (author_id, text, card) values ($1, $2, $3) returning id', [req.userId, text, card]);
  res.status(201).json(await getPost(req.userId, row.id));
});

socialRoutes.get('/feed', async (req, res) => {
  res.json(await page(req, 'true', []));
});

socialRoutes.get('/users/:id/posts', async (req, res) => {
  const userId = req.params.id === 'me' ? req.userId : uuidParam(req.params.id, 'Usuário');
  res.json(await page(req, 'p.author_id = $2', [userId]));
});

socialRoutes.get('/posts/:id', async (req, res) => {
  res.json(await getPost(req.userId, uuidParam(req.params.id)));
});

socialRoutes.post('/posts/:id/like', async (req, res) => {
  const postId = uuidParam(req.params.id);
  await tx(async client => {
    const ins = await client.query(
      'insert into likes (post_id, user_id) select $1, $2 where exists (select 1 from posts where id = $1) on conflict do nothing',
      [postId, req.userId],
    );
    if (ins.rowCount) await client.query('update posts set like_count = like_count + 1 where id = $1', [postId]);
  });
  res.json(await getPost(req.userId, postId));
});

socialRoutes.delete('/posts/:id/like', async (req, res) => {
  const postId = uuidParam(req.params.id);
  await tx(async client => {
    const del = await client.query('delete from likes where post_id = $1 and user_id = $2', [postId, req.userId]);
    if (del.rowCount) await client.query('update posts set like_count = greatest(like_count - 1, 0) where id = $1', [postId]);
  });
  res.json(await getPost(req.userId, postId));
});

socialRoutes.get('/posts/:id/comments', async (req, res) => {
  const postId = uuidParam(req.params.id);
  const rows = await query(
    `select c.*, u.username, u.handle from comments c join users u on u.id = c.author_id
      where c.post_id = $1 order by c.created_at`,
    [postId],
  );
  res.json(rows.map(r => ({ id: r.id, author: { id: r.author_id, username: r.username, handle: r.handle }, text: r.text, createdAt: r.created_at })));
});

socialRoutes.post('/posts/:id/comments', async (req, res) => {
  const postId = uuidParam(req.params.id);
  const text = String(req.body?.text ?? '').trim().slice(0, 500);
  if (!text) throw new HttpError(400, 'Comentário vazio');
  const comment = await tx(async client => {
    const post = await client.query('update posts set comment_count = comment_count + 1 where id = $1 returning id', [postId]);
    if (!post.rowCount) throw new HttpError(404, 'Post não encontrado');
    const { rows } = await client.query(
      'insert into comments (post_id, author_id, text) values ($1, $2, $3) returning *', [postId, req.userId, text]);
    return rows[0];
  });
  const [me] = await query('select username, handle from users where id = $1', [req.userId]);
  res.status(201).json({ id: comment.id, author: { id: req.userId, ...me }, text: comment.text, createdAt: comment.created_at });
});

socialRoutes.post('/users/:id/follow', async (req, res) => {
  const other = uuidParam(req.params.id, 'Usuário');
  if (other === req.userId) throw new HttpError(400, 'Não dá pra seguir você mesma');
  const [exists] = await query('select 1 from users where id = $1', [other]);
  if (!exists) throw new HttpError(404, 'Usuário não encontrado');
  await query('insert into follows (follower_id, followee_id) values ($1, $2) on conflict do nothing', [req.userId, other]);
  res.status(204).end();
});

socialRoutes.delete('/users/:id/follow', async (req, res) => {
  const other = uuidParam(req.params.id, 'Usuário');
  await query('delete from follows where follower_id = $1 and followee_id = $2', [req.userId, other]);
  res.status(204).end();
});
