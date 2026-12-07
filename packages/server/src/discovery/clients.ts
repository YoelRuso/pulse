// Clientes del AWS SDK contra el LocalStack de la configuración. Es el único sitio que los crea,
// así el endpoint validado por `loadConfig` es el único destino posible.
import { LambdaClient } from '@aws-sdk/client-lambda';
import { SNSClient } from '@aws-sdk/client-sns';
import { SQSClient } from '@aws-sdk/client-sqs';
import type { Config } from '../config.js';

export interface AwsClients {
  sns: SNSClient;
  sqs: SQSClient;
  lambda: LambdaClient;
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
  };
}
