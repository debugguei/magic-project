[← Back to language selection](./README.md)

# Grimório · MTG Collection Social Network

## What it is
A social network for Magic: The Gathering players and collectors. The core idea is to remove the chore of registering cards one by one: the user photographs a card and the system does the rest.

From photo to collection, the system:
1. finds the card in the image and corrects its perspective (computer vision);
2. reads the printed text with a vision-capable AI model;
3. checks the card on Scryfall (and on a second source when Scryfall finds nothing) to complete the data: name, set, collector number, language, mana cost, type, rarity and official image;
4. saves it to the user's collection.

The app also has decks, card search, estimated prices, account settings and email password recovery, and is available in Portuguese and English. The current version is **1.9** (see [`CHANGELOG.md`](./CHANGELOG.md)). The API already offers the social side (posts, likes, comments and following other players); the feed screen does not exist in the app yet.

## Why the architecture is distributed
Reading a card takes a few seconds (AI and external lookups). If the API waited for that, the app would freeze and every usage spike would overload the server. So the API only receives the photo, records the request and answers immediately; the heavy work goes to a queue and is done by independent workers, as many as needed at the same time. The app follows progress by polling the request status.

```
App/Web (Ionic) ──HTTP──> API (Node) ──AMQP──> RabbitMQ ──> Java worker (N threads, N instances)
                            │                                 │        │          │
                            └──── Postgres (Neon) ◄───────────┘        │          └─> Scryfall / magicthegathering.io
                                  users, scans, photos                 └─> Vision service (YOLO + OpenCV)
                                                                           and vision AI (Groq; Gemini as backup)
```

## System parts

| Part | Purpose | Technology |
|---|---|---|
| `repo-dev-mobile` | User interface: camera, collection, decks, search, profile and settings | Ionic 8, Angular 18, Capacitor 6 |
| `api-core` | Business rules: accounts and password recovery, collection, prices, decks, feed and photo intake; publishes requests to the queue | Node.js, Express, JWT |
| `repo-comp-distribuida` | Worker that consumes the queue and turns a photo into a card, with parallelism and fault tolerance | Java 17, RabbitMQ |
| `repo-processamento-imagem` | Detects the card in the photo, fixes perspective and enhances the image before reading; also holds training and evaluation | Python, OpenCV, YOLOv8 (ONNX) |
| `infra` | Database schema, packaging for hosting, end-to-end test scripts and the APK workflow | SQL, Node, Bash |
| `docs` | API contracts and presentation material | Markdown |

### Services used
- **RabbitMQ (CloudAMQP):** durable scan queue with manual acknowledgement, retries and a dead letter queue.
- **PostgreSQL (Neon):** users, collection, decks, feed, scan status and the photos themselves.
- **Brevo:** sends the password recovery email.
- **Groq:** vision model that reads the card; Gemini is the backup.
- **Scryfall and magicthegathering.io:** card databases used to confirm and complete the reading. The estimated price also comes from Scryfall (in USD, converted to BRL at the day's rate).
- **Discloud:** hosting for the API with the website, the worker and the vision service.
- **GitHub Actions:** builds the Android APK.

## How a photo becomes a card
1. The app asks the API for a new scan and receives a signed address to upload the photo.
2. The app uploads the photo; the API stores it and publishes the request to the queue.
3. A free worker takes the request, sends the photo to the vision service (which crops and straightens the card) and then to the AI.
4. The worker confirms the data against the card databases and writes the card to the collection.
5. The app, which was polling the status, shows the result.

Scan status: `PENDING` → `QUEUED` → `PROCESSING` → `DONE`, or `NEEDS_REVIEW` (could not read the name), `NO_TEXT` (no text found) and `ERROR`.

## Password recovery
On the login screen, "Forgot my password" asks for the email; the API sends (through Brevo) a link that opens the new-password page in the browser. The link is valid for 1 hour and works only once; only its hash is stored. The answer is always the same, whether the account exists or not. Needs `BREVO_API_KEY` and `MAIL_FROM` in the API `.env`.

## Reliability guarantees
- A message leaves the queue only after the card is saved; if a worker dies midway, another one redoes it.
- Transient errors (AI down, network) are retried up to 3 times; then the message goes to the dead letter queue and the scan is marked as failed.
- Reprocessing the same scan never duplicates the card (the scan id is unique in the collection).
- If the vision service or the main AI fails, the system continues with the original photo or the backup AI.

## Folder structure
```text
magic-project/
├── api-core/                    REST API and website server
├── docs/                        API contracts and presentations
├── infra/                       database schema, packaging, tests and APK workflow
├── repo-dev-mobile/             [submodule] application
├── repo-comp-distribuida/       [submodule] worker
└── repo-processamento-imagem/   [submodule] computer vision
```

Each submodule is a separate repository with its own `.gitignore`. Secrets (`.env`), generated packages (`dist/`) and training data stay out of version control.
