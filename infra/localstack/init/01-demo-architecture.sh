#!/bin/bash
# Crea una arquitectura de ejemplo en LocalStack para desarrollar Pulse:
#
#   EventBridge (default, source demo.orders) ─> SNS demo-orders
#   SNS demo-orders ─┬─> SQS demo-orders-queue ──> Lambda demo-process-order
#                    │        └─(3 fallos)─> SQS demo-orders-dlq <─(fallo asíncrono)─┘
#                    └─> SQS demo-notifications-queue
#   S3 demo-receipts ─(objeto creado)─> SQS demo-notifications-queue
#   Scheduler demo-nightly-report ─(una vez al día)─> SQS demo-notifications-queue
#
# Se ejecuta dentro del contenedor cuando LocalStack está listo (ready.d).
set -euo pipefail

REGION="${AWS_DEFAULT_REGION:-us-east-1}"
ACCOUNT="000000000000"

echo "[pulse] Creando arquitectura de ejemplo…"

TOPIC_ARN=$(awslocal sns create-topic --name demo-orders --query TopicArn --output text)

DLQ_URL=$(awslocal sqs create-queue --queue-name demo-orders-dlq --query QueueUrl --output text)
DLQ_ARN="arn:aws:sqs:${REGION}:${ACCOUNT}:demo-orders-dlq"

ORDERS_URL=$(awslocal sqs create-queue --queue-name demo-orders-queue \
  --attributes "{\"RedrivePolicy\":\"{\\\"deadLetterTargetArn\\\":\\\"${DLQ_ARN}\\\",\\\"maxReceiveCount\\\":\\\"3\\\"}\",\"VisibilityTimeout\":\"10\"}" \
  --query QueueUrl --output text)
ORDERS_ARN="arn:aws:sqs:${REGION}:${ACCOUNT}:demo-orders-queue"

NOTIF_URL=$(awslocal sqs create-queue --queue-name demo-notifications-queue --query QueueUrl --output text)
NOTIF_ARN="arn:aws:sqs:${REGION}:${ACCOUNT}:demo-notifications-queue"

awslocal sns subscribe --topic-arn "$TOPIC_ARN" --protocol sqs --notification-endpoint "$ORDERS_ARN" >/dev/null
awslocal sns subscribe --topic-arn "$TOPIC_ARN" --protocol sqs --notification-endpoint "$NOTIF_ARN" >/dev/null

# Empaqueta la Lambda en /tmp (el directorio de origen está montado en solo lectura).
python3 -c "import zipfile; z = zipfile.ZipFile('/tmp/process_order.zip', 'w'); z.write('/opt/pulse/lambdas/process_order.py', 'process_order.py'); z.close()"

awslocal lambda create-function \
  --function-name demo-process-order \
  --runtime python3.12 \
  --handler process_order.handler \
  --zip-file fileb:///tmp/process_order.zip \
  --role "arn:aws:iam::${ACCOUNT}:role/demo-lambda-role" >/dev/null

awslocal lambda wait function-active-v2 --function-name demo-process-order

awslocal lambda create-event-source-mapping \
  --function-name demo-process-order \
  --event-source-arn "$ORDERS_ARN" \
  --batch-size 1 >/dev/null

# Si una invocación asíncrona falla, el evento acaba en la DLQ.
awslocal lambda put-function-event-invoke-config \
  --function-name demo-process-order \
  --destination-config "{\"OnFailure\":{\"Destination\":\"${DLQ_ARN}\"}}" >/dev/null

# Cada recibo que se sube a S3 genera un aviso.
awslocal s3api create-bucket --bucket demo-receipts >/dev/null
awslocal s3api put-bucket-notification-configuration --bucket demo-receipts \
  --notification-configuration "{\"QueueConfigurations\":[{\"QueueArn\":\"${NOTIF_ARN}\",\"Events\":[\"s3:ObjectCreated:*\"]}]}"

# Los eventos de pedidos del bus por defecto se publican en el tópico.
awslocal events put-rule --name demo-orders-to-sns \
  --event-pattern '{"source":["demo.orders"]}' >/dev/null
awslocal events put-targets --rule demo-orders-to-sns \
  --targets "Id=orders-topic,Arn=${TOPIC_ARN}" >/dev/null

# Un informe nocturno que deja un mensaje en la cola de avisos.
awslocal scheduler create-schedule --name demo-nightly-report \
  --schedule-expression 'rate(1 day)' \
  --flexible-time-window Mode=OFF \
  --target "{\"Arn\":\"${NOTIF_ARN}\",\"RoleArn\":\"arn:aws:iam::${ACCOUNT}:role/demo-scheduler-role\",\"Input\":\"{\\\"report\\\":\\\"nightly\\\"}\"}" >/dev/null

echo "[pulse] Arquitectura de ejemplo lista:"
echo "[pulse]   tópico  $TOPIC_ARN"
echo "[pulse]   colas   $ORDERS_URL, $NOTIF_URL, $DLQ_URL"
echo "[pulse]   lambda  demo-process-order (lee de demo-orders-queue)"
echo "[pulse]   bucket  demo-receipts, regla demo-orders-to-sns, programación demo-nightly-report"
