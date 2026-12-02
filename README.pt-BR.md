[← Voltar para a seleção de idioma](./README.md)

# Grimório · MTG Collection Social Network

## O que é
Uma rede social para jogadores e colecionadores de Magic: The Gathering. A ideia central é tirar o trabalho de cadastrar carta por carta: o usuário fotografa a carta e o sistema faz o resto.

Da foto até a coleção, o sistema:
1. encontra a carta na imagem e corrige a perspectiva (visão computacional);
2. lê o texto impresso com um modelo de IA com visão;
3. confere a carta no Scryfall (e numa segunda fonte, quando o Scryfall não encontra) para completar os dados: nome, edição, número de colecionador, idioma, custo de mana, tipo, raridade e imagem oficial;
4. salva na coleção do usuário.

Além disso, o app tem decks, busca de cartas, preço estimado, configurações da conta e recuperação de senha por e-mail, e está disponível em português e inglês. A versão atual é a **1.9** (veja o [`CHANGELOG.md`](./CHANGELOG.md)). A API também já oferece a parte social (posts, curtidas, comentários e seguir outros jogadores); a tela do feed ainda não existe no app.

## Por que a arquitetura é distribuída
Ler uma carta leva alguns segundos (IA e consultas externas). Se a API esperasse esse tempo, o app travaria e cada pico de uso derrubaria o servidor. Por isso a API só recebe a foto, registra o pedido e responde na hora; o trabalho pesado vai para uma fila e é feito por workers independentes, que podem ser vários ao mesmo tempo. O app acompanha o andamento consultando o status do pedido.

```
App/Site (Ionic) ──HTTP──> API (Node) ──AMQP──> RabbitMQ ──> Worker Java (N threads, N instâncias)
                             │                                  │        │          │
                             └──── Postgres (Neon) ◄────────────┘        │          └─> Scryfall / magicthegathering.io
                                   usuários, scans, fotos                └─> Serviço de visão (YOLO + OpenCV)
                                                                             e IA de visão (Groq; Gemini de reserva)
```

## Partes do sistema

| Parte | Para que serve | Tecnologia |
|---|---|---|
| `repo-dev-mobile` | Interface do usuário: câmera, coleção, decks, busca, perfil e configurações | Ionic 8, Angular 18, Capacitor 6 |
| `api-core` | Regras de negócio: contas e recuperação de senha, coleção, preços, decks, feed e recebimento das fotos; publica os pedidos na fila | Node.js, Express, JWT |
| `repo-comp-distribuida` | Worker que consome a fila e transforma foto em carta, com paralelismo e tolerância a falhas | Java 17, RabbitMQ |
| `repo-processamento-imagem` | Detecta a carta na foto, corrige a perspectiva e melhora a imagem antes da leitura; também guarda treino e avaliação | Python, OpenCV, YOLOv8 (ONNX) |
| `infra` | Esquema do banco, empacotamento para hospedagem, scripts de teste de ponta a ponta e workflow do APK | SQL, Node, Bash |
| `docs` | Contratos da API e material das apresentações | Markdown |

### Serviços usados
- **RabbitMQ (CloudAMQP):** fila durável de scans, com confirmação manual, novas tentativas e fila de mensagens mortas.
- **PostgreSQL (Neon):** usuários, coleção, decks, feed, status dos scans e as próprias fotos.
- **Brevo:** envio do e-mail de recuperação de senha.
- **Groq:** modelo com visão que lê a carta; Gemini entra como reserva.
- **Scryfall e magicthegathering.io:** bancos de dados de cartas usados para confirmar e completar a leitura. O preço estimado também vem do Scryfall (em dólar, convertido para real com a cotação do dia).
- **Discloud:** hospedagem da API com o site, do worker e do serviço de visão.
- **GitHub Actions:** gera o APK Android.

## Como uma foto vira carta
1. O app pede à API um novo scan e recebe um endereço assinado para enviar a foto.
2. O app envia a foto; a API guarda no banco e publica o pedido na fila.
3. Um worker livre pega o pedido, manda a foto ao serviço de visão (que recorta e endireita a carta) e depois à IA.
4. O worker confirma os dados nas bases de cartas e grava a carta na coleção.
5. O app, que consultava o status, mostra o resultado.

Status de um scan: `PENDING` → `QUEUED` → `PROCESSING` → `DONE`, ou `NEEDS_REVIEW` (não conseguiu ler o nome), `NO_TEXT` (não achou texto) e `ERROR`.

## Recuperação de senha
Na tela de login, "Esqueci minha senha" pede o e-mail; a API manda (pelo Brevo) um link que abre a página de senha nova no navegador. O link vale 1 hora e só funciona uma vez; no banco fica apenas o hash dele. A resposta é sempre a mesma, exista a conta ou não. Precisa de `BREVO_API_KEY` e `MAIL_FROM` no `.env` da API.

## Garantias de confiabilidade
- A mensagem só sai da fila depois que a carta foi salva; se um worker cair no meio, outro refaz.
- Erros passageiros (IA fora do ar, rede) são repetidos até 3 vezes; depois a mensagem vai para a fila de mortas e o scan fica com erro.
- Reprocessar o mesmo scan nunca duplica a carta (o identificador do scan é único na coleção).
- Se o serviço de visão ou a IA principal falhar, o sistema segue com a foto original ou com a IA de reserva.

## Estrutura de pastas
```text
magic-project/
├── api-core/                    API REST e servidor do site
├── docs/                        contratos da API e apresentações
├── infra/                       esquema do banco, empacotamento, testes e workflow do APK
├── repo-dev-mobile/             [submódulo] aplicativo
├── repo-comp-distribuida/       [submódulo] worker
└── repo-processamento-imagem/   [submódulo] visão computacional
```

Cada submódulo é um repositório separado, com seu próprio `.gitignore`. Segredos (`.env`), pacotes gerados (`dist/`) e dados de treino ficam fora do controle de versão.
