[← Back to language selection](./README.md)

# Booksheelf Social Network

### About the Project
An event-driven social network for book readers. Users can identify and add books to their digital shelves simply by taking a picture of the book cover. The system processes the image using Computer Vision and Large Language Models (LLMs) to automatically extract structured data (Title, Author, Publisher).

### Architecture & Technologies
Distributed architecture: the API, the website and the worker run on Discloud and everything else uses free services, without Docker:
* **Frontend:** Ionic / Angular (Mobile App)
* **REST API:** Node.js + Express in `api-core/` (JWT auth, collection, decks, feed, scans) — contract in `docs/contracts/`
* **Hosting:** Discloud (API + website as one `site` app, worker as a second app); RabbitMQ on CloudAMQP (free plan); Android APK built by GitHub Actions
* **Queue:** RabbitMQ (quorum queue with redelivery and DLQ)
* **Database & images:** Neon Postgres (free plan); scan photos are stored in the database
* **Computer Vision & AI:** vision model on Groq (free plan) + Scryfall validation; OpenCV preprocessing in `repo-processamento-imagem`
* **Distributed Worker:** Multithreaded Java 17 (Maven) application for queue polling and parallel processing

### Repository & Folder Structure
This is a monorepo containing three independent child repositories (Git Submodules). Below is the macro structure of the ecosystem:

```text
/bookshelf-project
│
├── prjDevMob/                      # Mobile App Repository
│   ├── src/app/                    # Pages, Core services, and Shared components
│   ├── src/environments/           # API URLs and environment variables
│   ├── capacitor.config.ts         # Hardware configuration (Camera integration)
│   └── package.json                # Node dependencies
│
├── repo-processamento-imagem/      # Computer Vision & AI Repository
│   ├── src/pre_processamento/      # Image enhancement before OCR
│   ├── src/ocr/                    # AWS Rekognition integration
│   ├── src/ia_parser/              # Amazon Bedrock (LLM) JSON structuring
│   ├── utils/                      # Execution time and accuracy metrics
│   └── .env                        # AWS credentials (Git-ignored)
│
└── repo-comp-distribuida/          # Distributed Worker Repository (Java)
    ├── src/mensageria/             # AWS SQS polling scripts
    ├── src/paralelismo/            # Thread pool and concurrency manager
    ├── src/orquestrador/           # Service orchestration (Image -> LLM -> DynamoDB)
    ├── .env                        # Environment variables
    └── pom.xml                     # Dependencies and build (Maven)