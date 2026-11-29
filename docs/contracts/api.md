# Contrato da API (api-core)

Base: `https://<subdominio>.discloud.app/api` (local: `http://localhost:3000/api`).
Rotas marcadas com 🔒 exigem `Authorization: Bearer <token>`; o `auth.interceptor.ts` do app já manda.
Erros sempre vêm como `{ "error": "mensagem" }` com o status HTTP certo (400, 401, 404, 409, 503).

`GET /health` (público) mostra se o banco e o RabbitMQ estão respondendo.

O fluxo de leitura de carta por foto (`/scans`) está detalhado em [scans.md](./scans.md).

## Modelos

```ts
// igual ao src/app/models/card.model.ts do app
MtgCard   { id, name, manaCost?, cmc, colors?, type, rarity, text?, flavor?, artist?, number?,
            power?, toughness?, imageUrl?, set, source?, quantity? }
UserProfile { id, username, handle, email, isGuest: false, favoriteFormat, totalCards, totalDecks }
Deck      { id, name, format, commander?: MtgCard, cards: MtgCard[] }
Post      { id, author: { id, username, handle }, text, card?: MtgCard,
            likeCount, commentCount, likedByMe, createdAt }
Comment   { id, author: { id, username, handle }, text, createdAt }
```

## Auth

### POST /auth/register
```json
// request
{ "email": "rafa@exemplo.com", "password": "123456", "username": "Rafa" }
// 201
{ "token": "eyJ...", "user": { "id": "uuid", "username": "Rafa", "handle": "@rafa", "email": "rafa@exemplo.com",
  "isGuest": false, "favoriteFormat": "Commander / EDH", "totalCards": 0, "totalDecks": 0 } }
```
`409` se o e-mail já tem conta. Senha com pelo menos 6 caracteres.

### POST /auth/login
```json
{ "email": "rafa@exemplo.com", "password": "123456" }
// 200: mesmo formato do register. 401 se e-mail/senha errados.
```

## Perfil 🔒

| Rota | Body | Resposta |
| --- | --- | --- |
| `GET /profile` | | `UserProfile` (com `totalCards` e `totalDecks` calculados) |
| `PATCH /profile/username` | `{ "username": "Novo Nome" }` | `UserProfile` (handle recalculado) |
| `PATCH /profile` | `{ "favoriteFormat": "Modern" }` | `UserProfile` |

## Cartas (públicas, via Scryfall)

| Rota | Resposta |
| --- | --- |
| `GET /cards/search?q=elves&color=G` | `MtgCard[]` (até 60). `color` = W, U, B, R, G ou C |
| `GET /cards/{scryfallId}` | `MtgCard` ou 404 |

## Coleção 🔒

| Rota | Body | Resposta |
| --- | --- | --- |
| `GET /collection` | | `MtgCard[]` com `quantity`; inclui as cartas que o worker salvou a partir das fotos |
| `POST /collection` | `MtgCard` | `201` `MtgCard` com a `quantity` nova (carta repetida soma) |
| `POST /collection/bulk` | `{ "cards": MtgCard[] }` | `201` coleção inteira |

Carta lida pela câmera sem confirmação no Scryfall vem com `id = "scan-<scanId>"`, `source = "ocr"` e `imageUrl` apontando pra foto do usuário (`/api/images/<scanId>`, link assinado de 1 h).

## Decks 🔒

| Rota | Body | Resposta |
| --- | --- | --- |
| `GET /decks` | | `Deck[]` |
| `POST /decks` | `{ "id"?: "deck-123", "name": "Elfos", "format": "Commander" }` | `201` `Deck` |
| `POST /decks/{id}/cards` | `MtgCard` | `Deck` (repetida soma 1) |
| `POST /decks/{id}/cards/bulk` | `{ "cards": MtgCard[] }` (cada um pode ter `quantity`) | `Deck` |

## Social 🔒

| Rota | Body | Resposta |
| --- | --- | --- |
| `GET /feed?limit=20&cursor=` | | `{ "posts": Post[], "nextCursor": "..." \| null }`, mais novo primeiro |
| `POST /posts` | `{ "text": "...", "card"?: MtgCard }` | `201` `Post` |
| `GET /posts/{id}` | | `Post` |
| `POST /posts/{id}/like` | | `Post` (curtir 2x conta 1) |
| `DELETE /posts/{id}/like` | | `Post` |
| `GET /posts/{id}/comments` | | `Comment[]`, mais antigo primeiro |
| `POST /posts/{id}/comments` | `{ "text": "..." }` | `201` `Comment` |
| `GET /users/{id}/posts?limit=&cursor=` | | igual ao feed; `id = me` pra você |
| `POST /users/{id}/follow` | | `204` |
| `DELETE /users/{id}/follow` | | `204` |

Paginação: mande o `nextCursor` recebido em `?cursor=` pra pegar a próxima página. Quando vier `null`, acabou.

## Leitura de carta por foto 🔒

| Rota | Resposta |
| --- | --- |
| `POST /scans` | `201 { scanId, imagePath, uploadUrl, expiresIn }` |
| `POST /scans/{id}/uploaded` | `202 { scanId, status: "QUEUED" }` (depois de subir a foto no `uploadUrl`) |
| `GET /scans/{id}` | `{ scanId, status, card?, errorMsg? }` |

Detalhes, status e o JSON da carta: [scans.md](./scans.md).
