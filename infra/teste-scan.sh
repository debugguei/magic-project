#!/usr/bin/env bash
# Teste de ponta a ponta pela API, sem o app: faz o que o celular faria.
#   1) cria/loga um usuário de teste  2) pede a URL de upload  3) sobe a foto pela URL assinada da API
#   4) avisa a API (que publica no RabbitMQ)  5) espera o worker terminar
#
# Uso: bash infra/teste-scan.sh foto-de-uma-carta.jpg [http://localhost:3000/api]
set -euo pipefail

FOTO=${1:?passe o caminho de uma foto de carta}
API=${2:-http://localhost:3000/api}
EMAIL=teste-scan@exemplo.com
SENHA=teste123

json() { python3 -c "import sys,json; d=json.load(sys.stdin); print(d$1)"; }

echo "== Login do usuário de teste"
TOKEN=$(curl -s -X POST "$API/auth/login" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$SENHA\"}" | json ".get('token','')")
if [ -z "$TOKEN" ]; then
  TOKEN=$(curl -s -X POST "$API/auth/register" -H 'Content-Type: application/json' \
    -d "{\"email\":\"$EMAIL\",\"password\":\"$SENHA\",\"username\":\"Teste Scan\"}" | json "['token']")
fi
AUTH="Authorization: Bearer $TOKEN"

echo "== Pedindo URL de upload"
TICKET=$(curl -s -X POST "$API/scans" -H "$AUTH" -H 'Content-Type: application/json' -d '{"contentType":"image/jpeg"}')
SCAN_ID=$(echo "$TICKET" | json "['scanId']")
UPLOAD_URL=$(echo "$TICKET" | json "['uploadUrl']")
echo "   scan $SCAN_ID"

echo "== Subindo a foto (fica no Postgres, tabela scan_images)"
curl -s -f -X PUT "$UPLOAD_URL" -H 'Content-Type: image/jpeg' --data-binary @"$FOTO" > /dev/null && echo "   ok"

echo "== Avisando a API (vai pro RabbitMQ)"
curl -s -X POST "$API/scans/$SCAN_ID/uploaded" -H "$AUTH" | json "['status']"

echo "== Esperando o worker (até 90 s)"
for i in $(seq 1 45); do
  RES=$(curl -s "$API/scans/$SCAN_ID" -H "$AUTH")
  STATUS=$(echo "$RES" | json "['status']")
  echo "   $STATUS"
  case "$STATUS" in DONE|NO_TEXT|NEEDS_REVIEW|ERROR) break ;; esac
  sleep 2
done
echo "$RES" | python3 -m json.tool
