# api-core · API do Grimório

Servidor que une todas as partes do sistema. É a única porta de entrada do app: cuida das contas, da coleção, dos decks e da parte social, recebe as fotos das cartas e entrega os pedidos de leitura ao worker por uma fila. Também serve o site (a versão web do app).

## Para que serve
- **Contas:** cadastro e login com token (JWT); perfil, nome, @usuário, e-mail e senha; recuperação de senha por e-mail; um administrador é criado a partir de variáveis de ambiente (a senha dele é regravada a cada início da API).
- **Coleção e decks:** guarda as cartas de cada usuário e os decks, inclusive as cartas lidas pela câmera; permite excluir carta e trocar a foto dela por outra arte do Scryfall.
- **Preços:** estimativa por carta (Scryfall, em dólar convertido para real, com cache).
- **Busca de cartas:** consulta o Scryfall e devolve os dados no formato que o app usa.
- **Leitura por foto:** recebe a foto, registra o pedido e publica na fila; não espera a leitura terminar.
- **Social:** feed, posts, curtidas, comentários e seguir outros usuários.
- **Administração:** visão geral do sistema para administradores.

## Como a API fica rápida
A leitura de uma carta demora alguns segundos. A API não espera: ela grava o scan, publica `{ scanId, userId, imagePath }` na fila `scans` do RabbitMQ e responde. O worker faz o trabalho e atualiza o status no banco; o app consulta `GET /api/scans/:id` até o resultado sair.

## Fluxo da foto
1. `POST /api/scans` cria o scan (`PENDING`) e devolve um endereço assinado de envio, válido por 2 horas.
2. `PUT /api/images/:id` recebe a foto e a grava no Postgres. A assinatura é um HMAC, então só quem pediu o scan consegue enviar.
3. `POST /api/scans/:id/uploaded` confere que a foto chegou, publica na fila e muda o status para `QUEUED`.
4. `GET /api/scans/:id` mostra o andamento: `PROCESSING`, `DONE`, `NEEDS_REVIEW`, `NO_TEXT` ou `ERROR`.

Um scan que fica em `PENDING` sem foto no banco significa que o envio (passo 2) falhou.

## Rotas
Contrato completo, com os formatos de entrada e saída, em `docs/contracts/`. As rotas marcadas com ✓ exigem o cabeçalho `Authorization: Bearer <token>`.

| Rota | Auth | O que faz |
|---|---|---|
| `GET /api/health` | | Mostra se o banco e o RabbitMQ estão respondendo |
| `POST /api/auth/register`, `POST /api/auth/login` | | Cria conta e entra; devolve token e usuário |
| `POST /api/auth/forgot`, `POST /api/auth/reset` | | Pede o link de recuperação por e-mail; troca a senha com o código do link (vale 1 h, uso único) |
| `GET /api/cards/search` | | Busca com filtros: `q`, `colors`, `format`, `type`, `cmc`, `set`, `rarity`, `prints=1` (cada edição separada) |
| `GET /api/cards/sets`, `/prints`, `/pt`, `/:id` | | Lista de edições, artes de uma carta, tradução em português de cartas salvas e detalhe |
| `GET /api/profile`, `PATCH /api/profile/username`, `/handle`, `/email`, `POST /api/profile/password` | ✓ | Perfil e configurações da conta (e-mail e senha pedem a senha atual) |
| `GET/POST /api/collection`, `POST /api/collection/bulk` | ✓ | Coleção do usuário |
| `GET /api/collection/prices`, `PATCH /api/collection/:id/image`, `DELETE /api/collection/:id` | ✓ | Preços, troca da foto da carta e exclusão |
| `GET/POST /api/decks`, `POST /api/decks/:id/cards`, `.../cards/bulk` | ✓ | Decks e suas cartas |
| `POST /api/scans`, `POST /api/scans/:id/uploaded`, `GET /api/scans/:id` | ✓ | Leitura de carta por foto |
| `PUT /api/images/:id` | assinatura | Recebe a foto do scan |
| `GET /api/feed`, `POST /api/posts`, `GET /api/posts/:id` | ✓ | Feed e posts |
| `POST/DELETE /api/posts/:id/like`, `GET/POST /api/posts/:id/comments` | ✓ | Curtidas e comentários |
| `GET /api/users/:id/posts`, `POST/DELETE /api/users/:id/follow` | ✓ | Perfil social e seguir |

## Segurança
- Cabeçalhos de segurança em todas as respostas e limite de requisições por IP (geral e mais rígido no login, cadastro e recuperação de senha).
- Senhas com bcrypt (6 a 72 caracteres); o login leva o mesmo tempo exista a conta ou não.
- Token JWT (HS256) deixa de valer quando a senha é trocada.
- Em produção, definir `JWT_SECRET` longo e `CORS_ORIGINS` com só os endereços do app.

## Dados e serviços
| O quê | Onde |
|---|---|
| Usuários, coleção, decks, feed, scans e fotos | PostgreSQL (Neon); tabelas em `infra/schema.sql`, criadas e atualizadas automaticamente quando a API inicia |
| Fila de leitura | RabbitMQ (CloudAMQP), fila `scans` |
| Dados de cartas e preços | Scryfall |
| E-mail de recuperação de senha | Brevo (API HTTP) |

## Variáveis de ambiente
Modelo em `.env.example`. As principais: `PORT` (8080), `DATABASE_URL`, `RABBITMQ_URL`, `QUEUE`, `PUBLIC_URL` (base do link do e-mail), `JWT_SECRET`, `CORS_ORIGINS`, `ADMIN_EMAIL`/`ADMIN_PASSWORD`/`ADMIN_USERNAME` e, para a recuperação de senha, `BREVO_API_KEY`, `MAIL_FROM` e `MAIL_FROM_NAME`. Sem a chave do Brevo a API continua funcionando, mas só escreve o link nos logs em vez de mandar e-mail. Nunca versionar o `.env`.

## Organização
| Pasta | Conteúdo |
|---|---|
| `src` | Código da API: rotas, acesso ao banco, publicação na fila e autenticação |
| `public` | Site gerado a partir do app (copiado no empacotamento, não versionado) |
| `schema.sql` | Cópia do esquema do banco usada na inicialização (copiada no empacotamento) |
| `discloud.config` | Configuração de hospedagem (aplicativo do tipo site, porta 8080) |
