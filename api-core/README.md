# api-core — API REST (Node + Express + Postgres)

Backend que o `repo-dev-mobile` chama em `http://<servidor>:3000/api`: login, perfil, coleção, decks, busca de cartas (Scryfall), leitura de carta por foto e a parte social (feed, curtidas, comentários, seguir).

| Peça | Onde |
| --- | --- |
| Banco | Postgres no Neon (tabelas em `infra/schema.sql`) |
| Fotos | No próprio Postgres (tabela `scan_images`), por URL assinada |
| Fila pro worker | RabbitMQ (CloudAMQP), fila `scans` |
| Dados de cartas | Scryfall |

## Rodar

```bash
cd api-core
npm install
cp .env.example .env     # DATABASE_URL, PUBLIC_URL, RABBITMQ_URL, JWT_SECRET
npm start                # ou: npm run dev
```

Teste: `curl http://localhost:3000/api/health` → `{"ok":true,"db":{"ok":true},"rabbit":{"ok":true,...}}`.

A API escuta em `0.0.0.0`. Na Discloud ela roda como `TYPE=site` com `PORT=8080` e também serve o site (pasta `public/`, gerada pelo `infra/empacotar-discloud.mjs`): o app usa `https://<subdominio>.discloud.app/api`.

## Fluxo da foto

1. `POST /api/scans` → cria o scan (`PENDING`) e devolve `uploadUrl` (URL assinada da própria API, `PUT /api/images/:id`, vale 2 h).
2. O app faz `PUT` da foto em `uploadUrl`.
3. `POST /api/scans/:id/uploaded` → a API confere que a foto chegou e publica `{ scanId, userId, imagePath }` no RabbitMQ (`QUEUED`).
4. O worker processa; o app consulta `GET /api/scans/:id` até `DONE`.

## Rotas

Contrato completo com os JSONs: `docs/contracts/api.md`.

| Método e rota | Auth | O que faz |
| --- | --- | --- |
| `GET /api/health` | — | Banco e RabbitMQ respondendo? |
| `POST /api/auth/register` · `POST /api/auth/login` | — | Devolve `{ token, user }` |
| `GET /api/cards/search?q=&color=` · `GET /api/cards/:id` | — | Scryfall |
| `GET /api/profile` · `PATCH /api/profile/username` · `PATCH /api/profile` | ✓ | Perfil |
| `GET /api/collection` · `POST /api/collection` · `POST /api/collection/bulk` | ✓ | Coleção (inclui as cartas lidas pela câmera) |
| `GET /api/decks` · `POST /api/decks` · `POST /api/decks/:id/cards` · `POST /api/decks/:id/cards/bulk` | ✓ | Decks |
| `POST /api/scans` · `POST /api/scans/:id/uploaded` · `GET /api/scans/:id` | ✓ | Leitura de carta por foto |
| `GET /api/feed` · `POST /api/posts` · `GET /api/posts/:id` | ✓ | Feed e posts |
| `POST`/`DELETE /api/posts/:id/like` · `GET`/`POST /api/posts/:id/comments` | ✓ | Curtidas e comentários |
| `GET /api/users/:id/posts` · `POST`/`DELETE /api/users/:id/follow` | ✓ | Perfil social |

✓ = header `Authorization: Bearer <token>`.

## Erros comuns

- `/api/health` com `db.ok: false`: confira o `DATABASE_URL` (tem que ser o **Session pooler**, não a conexão direta).
- `rabbit.ok: false`: RabbitMQ parado (`sudo systemctl status rabbitmq-server`) ou usuário/senha errados.
- `503 Tabelas não existem`: rode `infra/schema.sql` no SQL Editor do Neon.
- Upload falha com 403: link expirado ou `PUBLIC_URL` errado; com 500, falta a tabela `scan_images` (rode o `schema.sql` de novo).
