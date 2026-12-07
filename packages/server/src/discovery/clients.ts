// Clientes del AWS SDK contra el LocalStack de la configuración. Es el único sitio que los crea,
// así el endpoint validado por `loadConfig` es el único destino posible.
import { CloudWatchLogsClient } from '@aws-sdk/client-cloudwatch-logs';
import { EventBridgeClient } from '@aws-sdk/client-eventbridge';
import { LambdaClient } from '@aws-sdk/client-lambda';
import { S3Client } from '@aws-sdk/client-s3';
import { SchedulerClient } from '@aws-sdk/client-scheduler';
import { SNSClient } from '@aws-sdk/client-sns';
import { SQSClient } from '@aws-sdk/client-sqs';
import type { Config } from '../config.js';

export interface AwsClients {
  sns: SNSClient;
  sqs: SQSClient;
  lambda: LambdaClient;
  /** Solo para invocar: una Lambda que arranca en frío en LocalStack tarda más de 5 s. */
  lambdaInvoke: LambdaClient;
  s3: S3Client;
  events: EventBridgeClient;
  scheduler: SchedulerClient;
  /** Solo lectura: los logs de las Lambdas, para saber qué invocación procesó cada mensaje. */
  logs: CloudWatchLogsClient;
}

export function createClients(config: Config): AwsClients {
  const common = {
    endpoint: config.endpoint,
    region: config.region,
    credentials: config.credentials,
    // Si LocalStack no está levantado, mejor saberlo en un segundo que tras varios reintentos.
    maxAttempts: 2,
    requestHandler: { connectionTimeout: 1000, requestTimeout: 5000 },
  };
  return {
    sns: new SNSClient(common),
    // Por defecto el cliente de SQS manda cada petición al host de la URL de la cola
    // (`localhost.localstack.cloud`, que resuelve por DNS público). Así va siempre al endpoint.
    sqs: new SQSClient({ ...common, useQueueUrlAsEndpoint: false }),
    lambda: new LambdaClient(common),
    lambdaInvoke: new LambdaClient({
      ...common,
      // Sin reintentos: una invocación repetida ejecuta dos veces la función.
      maxAttempts: 1,
      requestHandler: { connectionTimeout: 1000, requestTimeout: 30_000 },
    }),
    // Igual que SQS: con el estilo de host virtual iría a `bucket.localhost`, no al endpoint.
    s3: new S3Client({ ...common, forcePathStyle: true }),
    events: new EventBridgeClient(common),
    scheduler: new SchedulerClient(common),
    logs: new CloudWatchLogsClient(common),
  };
}
