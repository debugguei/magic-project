-- Banco da MTG Collection Social Network (Postgres do Neon; funciona em qualquer Postgres 14+).
-- A API roda este arquivo sozinha toda vez que sobe (api-core/src/migrate.js). Rodar à mão no SQL Editor do Neon também funciona.

create extension if not exists pgcrypto;  -- gen_random_uuid()

-- Usuários (login próprio da API, com bcrypt + JWT)
create table if not exists users (
  id              uuid primary key default gen_random_uuid(),
  email           text not null unique,
  username        text not null,
  handle          text not null,
  password_hash   text not null,
  favorite_format text not null default 'Commander / EDH',
  is_admin        boolean not null default false,
  created_at      timestamptz not null default now()
);
alter table users add column if not exists is_admin boolean not null default false;

-- Leitura de carta por foto. A API cria (PENDING), o worker atualiza.
-- PENDING -> QUEUED -> PROCESSING -> DONE | NO_TEXT | NEEDS_REVIEW | ERROR
create table if not exists scans (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  status      text not null default 'PENDING',
  image_path  text not null,                 -- "<userId>/<scanId>.jpg"; a foto fica em scan_images
  result      jsonb,                         -- JSON final da carta (IA + Scryfall)
  error_msg   text,
  attempts    int  not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists scans_user_idx on scans (user_id, created_at desc);

-- Foto de cada scan, guardada no próprio banco (o app sobe pela API, o worker lê daqui)
create table if not exists scan_images (
  scan_id      uuid primary key references scans(id) on delete cascade,
  content_type text not null default 'image/jpeg',
  data         bytea not null,
  created_at   timestamptz not null default now()
);

-- Coleção. Dois tipos de linha:
--   adicionada pelo app: scan_id NULL, uma linha por (user, card_id) e quantity soma
--   lida pela câmera:    scan_id preenchido, uma linha por scan (o worker pode repetir sem duplicar)
create table if not exists collection_cards (
  id          bigserial primary key,
  user_id     uuid not null references users(id) on delete cascade,
  card_id     text not null,                 -- id do Scryfall, ou "scan-<scanId>" se não validou
  card        jsonb not null,
  quantity    int  not null default 1 check (quantity > 0),
  scan_id     uuid unique references scans(id) on delete set null,
  image_path  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists collection_manual_uniq
  on collection_cards (user_id, card_id) where scan_id is null;
create index if not exists collection_user_idx on collection_cards (user_id);

-- Decks (as cartas ficam num jsonb, no mesmo formato que o app usa)
create table if not exists decks (
  user_id     uuid not null references users(id) on delete cascade,
  id          text not null,
  name        text not null,
  format      text not null default 'Commander',
  commander   jsonb,
  cards       jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (user_id, id)
);

-- Rede social
create table if not exists posts (
  id             uuid primary key default gen_random_uuid(),
  author_id      uuid not null references users(id) on delete cascade,
  text           text not null,
  card           jsonb,
  like_count     int not null default 0,
  comment_count  int not null default 0,
  created_at     timestamptz not null default now()
);
create index if not exists posts_feed_idx on posts (created_at desc, id desc);
create index if not exists posts_author_idx on posts (author_id, created_at desc);

create table if not exists likes (
  post_id     uuid not null references posts(id) on delete cascade,
  user_id     uuid not null references users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists comments (
  id          uuid primary key default gen_random_uuid(),
  post_id     uuid not null references posts(id) on delete cascade,
  author_id   uuid not null references users(id) on delete cascade,
  text        text not null,
  created_at  timestamptz not null default now()
);
create index if not exists comments_post_idx on comments (post_id, created_at);

create table if not exists follows (
  follower_id uuid not null references users(id) on delete cascade,
  followee_id uuid not null references users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);

-- Segurança: a API e o worker conectam com o usuário dono das tabelas (no Neon, neondb_owner), que passa por cima do RLS.
-- RLS ligado sem policies: só o dono das tabelas (o usuário da API e do worker) acessa.
alter table users            enable row level security;
alter table scans            enable row level security;
alter table scan_images      enable row level security;
alter table collection_cards enable row level security;
alter table decks            enable row level security;
alter table posts            enable row level security;
alter table likes            enable row level security;
alter table comments         enable row level security;
alter table follows          enable row level security;

-- Recuperação de senha: guarda só o hash (sha256) do código do link; o link vale 1 hora e some ao ser usado
create table if not exists password_resets (
  token_hash text primary key,
  user_id    uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists password_resets_user_idx on password_resets (user_id);
alter table password_resets enable row level security;
