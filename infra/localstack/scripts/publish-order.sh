#!/bin/bash
# Publica un pedido de prueba en el tópico demo-orders.
# Uso (desde la raíz): pnpm demo:order        → pedido que se procesa bien
#                      pnpm demo:order fail   → pedido que falla y acaba en la DLQ
set -euo pipefail

FAIL=false
[ "${1:-}" = "fail" ] && FAIL=true

ID="ord-$(date +%s)"
MESSAGE="{\"orderId\":\"${ID}\",\"correlationId\":\"corr-${ID}\",\"fail\":${FAIL}}"

awslocal sns publish \
  --topic-arn "arn:aws:sns:${AWS_DEFAULT_REGION:-us-east-1}:000000000000:demo-orders" \
  --message "$MESSAGE" >/dev/null

echo "[pulse] Publicado: $MESSAGE"
