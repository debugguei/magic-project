# Contrato: leitura de carta por foto

O app nunca fala com o banco nem com a fila. Ele pede uma URL assinada pra API, sobe a foto por essa URL (a foto fica no Postgres, tabela `scan_images`), avisa a API, e consulta o status. Quem lê a carta é o worker (`repo-comp-distribuida`).

```
app --POST /scans--------------> API --(scan PENDING + URL assinada)--> app
app --PUT foto (URL assinada)--> API --> Postgres (scan_images)
app --POST /scans/{id}/uploaded-> API --(confere a foto)--> RabbitMQ "scans" --> worker --> Groq --> Scryfall --> Postgres
app --GET /scans/{id} (a cada 2 s)--> API --> Postgres
```

Base: `https://<subdominio>.discloud.app/api`. Todas as rotas `/scans` exigem `Authorization: Bearer <token>`; a rota da foto (`/images`) é autorizada pela assinatura do link.

## 1. POST /api/scans

Cria o scan (`PENDING`) e devolve a URL de upload. A URL vale 2 horas e só serve pra subir a foto desse scan.

```json
// request (corpo opcional)
{ "contentType": "image/jpeg" }

// 201
{
  "scanId": "3f1c9a2e-8b7d-4c11-9e0a-5d6f7a8b9c01",
  "imagePath": "<userId>/3f1c9a2e-8b7d-4c11-9e0a-5d6f7a8b9c01.jpg",
  "uploadUrl": "https://<subdominio>.discloud.app/api/images/<scanId>?exp=<unix>&sig=<hmac>",
  "expiresIn": 7200
}
```

## 2. PUT {uploadUrl}

Sem token do app (a URL já traz a permissão). Aceita JPEG, PNG ou WebP, até 8 MB:

```
PUT <uploadUrl>
Content-Type: image/jpeg
<bytes da foto>
```

O `card-scan.service.ts` comprime antes (lado maior 1280 px, JPEG 0.7). Respostas: `200`, `403` (link inválido ou expirado), `409` (o scan já foi enviado), `413` (grande demais), `415` (tipo errado).

## 3. POST /api/scans/{scanId}/uploaded

A API confere que a foto chegou e publica no RabbitMQ. Chamar de novo não enfileira duas vezes.

```json
// 202
{ "scanId": "3f1c...", "status": "QUEUED" }
```

`409` se a foto ainda não tiver chegado.

Mensagem publicada na fila `scans` (persistente, JSON):

```json
{ "scanId": "3f1c...", "userId": "<uuid>", "imagePath": "<userId>/<scanId>.jpg" }
```

## 4. GET /api/scans/{scanId}

Só o dono vê (`404` pra qualquer outro). Quando `status = DONE`, vem a carta em `card`.

```json
{
  "scanId": "3f1c9a2e-8b7d-4c11-9e0a-5d6f7a8b9c01",
  "status": "DONE",
  "card": {
    "name": "Llanowar Elves",
    "edition": "M19",
    "edition_name": "Core Set 2019",
    "collector_number": "314",
    "mana_cost": "{G}",
    "type": "Creature — Elf Druid",
    "rarity": "Common",
    "oracle_text": "{T}: Add {G}.",
    "confidence": 0.91,
    "validated": true,
    "scryfall_id": "<uuid do Scryfall>",
    "image_url": "https://cards.scryfall.io/normal/...",
    "scryfall_uri": "https://scryfall.com/card/..."
  }
}
```

| status | quem grava | significado |
| --- | --- | --- |
| `PENDING` | API | URL gerada, foto ainda não confirmada |
| `QUEUED` | API / worker | na fila do RabbitMQ (ou esperando nova tentativa) |
| `PROCESSING` | worker | lendo a carta |
| `DONE` | worker | carta salva na coleção |
| `NEEDS_REVIEW` | worker | a IA não achou o nome (foto ruim ou não é carta) |
| `ERROR` | worker | falhou 3 vezes, ou a foto sumiu; detalhe em `errorMsg` |

`validated = true`: o worker achou a carta no Scryfall e os campos vieram de lá. Com `false`, os campos são só o que a IA leu. As imagens do Scryfall têm que ser mostradas sem cortar, filtrar ou cobrir os créditos (regra da API deles).

## Onde a carta aparece depois

O worker grava em `collection_cards` (uma linha por scan) e o `GET /api/collection` já inclui a carta, juntando com as que o usuário adicionou na mão pelo id do Scryfall. Carta sem match no Scryfall vem com `id = "scan-<scanId>"` e `imageUrl` = foto do usuário (`GET /api/images/<scanId>?exp=...&sig=...`, link assinado que vale 1 h).
