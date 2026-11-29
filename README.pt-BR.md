[← Voltar para a seleção de idioma](./README.md)

# Grimório: MTG Collection Social Network

### Sobre o Projeto
Rede social orientada a eventos para jogadores e colecionadores de Magic: The Gathering. O usuário tira uma foto da
carta; o sistema encontra a carta na foto (YOLOv8 + OpenCV), lê os dados com um modelo de visão, confere no Scryfall
e salva na coleção: nome, edição, número de colecionador, idioma, custo de mana, tipo e raridade. Também tem decks e
um feed social (posts, curtidas, comentários, seguir).

App: APK Android e site em `https://grimorio.discloud.app`.

### Arquitetura

```
App/Site (Ionic) ──HTTP──> API (Node, Discloud) ──AMQP──> RabbitMQ (CloudAMQP) ──> Worker Java (Discloud, N threads)
                              │                                                       │   │   │
                              └────────── Postgres (Neon): usuários, scans, fotos ◄───┘   │   └─> Scryfall (validação)
                                                                                          ├─> Serviço de visão (YOLO/OpenCV, Discloud)
                                                                                          └─> IA de visão (Groq; Gemini de reserva)
```

| Peça | Tecnologia | Onde roda |
|---|---|---|
| App mobile e site | Ionic 8 + Angular 18 + Capacitor 6 | celular (APK pelo GitHub Actions) e navegador |
| API REST | Node.js + Express (`api-core/`), JWT, contrato em `docs/contracts/` | Discloud (`grimorio`) |
| Fila | RabbitMQ: fila durável, ack manual, retry (3x), dead letter queue | CloudAMQP (grátis) |
| Worker | Java 17 multithread (`repo-comp-distribuida`) | Discloud |
| Visão computacional | Python + OpenCV + YOLOv8n em ONNX (`repo-processamento-imagem`) | Discloud (`grimorio-visao`) |
| Banco e fotos | PostgreSQL | Neon (grátis) |
| IA de leitura | modelo com visão no Groq, Gemini de reserva | APIs gratuitas |

### Estrutura do repositório

Monorepo com três **submódulos** (repositórios separados, cada um com seu dono e seu `.gitignore`) e três pastas
que ficam na raiz:

```text
magic-project/
├── api-core/                    # API REST (Node/Express) + serve o site
├── docs/contracts/              # contratos da API (api.md, scans.md)
├── infra/
│   ├── schema.sql               # tabelas do Postgres (rodar no SQL Editor do Neon)
│   ├── empacotar-discloud.mjs   # gera dist/*.zip pra subir na Discloud
│   ├── github-actions/          # workflow do APK (copiar pra repo-dev-mobile/.github/workflows/)
│   ├── teste-ia.py, teste-scan.sh
│   └── legado/                  # scripts da época do EC2 (não usados)
├── repo-dev-mobile/             # [submódulo] app Ionic + projeto Android (android/)
├── repo-comp-distribuida/       # [submódulo] worker Java (Maven)
└── repo-processamento-imagem/   # [submódulo] visão computacional, YOLO, avaliação, serviço de visão
```

### O que vai e o que NÃO vai pro git

| Vai pro git | NÃO vai (está no `.gitignore`) |
|---|---|
| código, `README`, `docs/`, `infra/` | **`.env`** (chaves e senhas) — só o `.env.example` vai |
| `.env.example` de cada parte (sem valores reais) | `dist/` (zips da Discloud, levam os `.env`) |
| `discloud.config` | `node_modules/`, `target/`, `www/`, `api-core/public/` (gerados no build) |
| `package-lock.json` | `android/app/build/`, `.gradle/` (build do Android) |
| `models/card_detector.onnx` (modelo final) | `dataset/`, `resultados/`, `runs/`, `*.pt` (dados e treinos) |
| fotos de `amostras/` e `docs/figuras/` | `.cache_ia.json`, `__pycache__/`, `.venv/` |

Os `.gitattributes` padronizam a quebra de linha (LF), então editar no Windows não faz o git mostrar o arquivo
inteiro como alterado.

**Como commitar** (submódulo primeiro, depois a raiz):

```bash
cd repo-processamento-imagem && git add -A && git commit -m "..." && git push && cd ..
cd repo-comp-distribuida     && git add -A && git commit -m "..." && git push && cd ..
cd repo-dev-mobile           && git add -A && git commit -m "..." && git push && cd ..
git add -A && git commit -m "..." && git push      # a raiz guarda em qual commit cada submódulo está
```

Antes de cada commit, confira com `git status` que nenhum `.env` aparece na lista.

### Como subir
Passo a passo completo no guia do projeto (Neon, CloudAMQP, Discloud, APK). Resumo:

1. `infra/schema.sql` no Neon.
2. Preencher `api-core/.env` e `repo-comp-distribuida/.env` a partir dos `.env.example`.
3. `npm run build` (repo-dev-mobile), `mvn -q package` (repo-comp-distribuida), `node infra/empacotar-discloud.mjs`.
4. Subir `dist/magic-api.zip`, `dist/magic-worker.zip` e `dist/magic-visao.zip` na Discloud.
5. APK: push no `repo-dev-mobile` com o workflow em `.github/workflows/`.
