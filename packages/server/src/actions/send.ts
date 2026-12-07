// Enviar un mensaje a un tópico SNS o a una cola SQS a petición del usuario (ADR 0009). Antes de
// enviar se busca el destino en LocalStack: solo se llega a lo que existe, nunca a un ARN
// cualquiera. No crea nada: si el destino no está, no se envía.
import { randomUUID } from 'node:crypto';
import { paginateListTopics, PublishCommand, type SNSClient } from '@aws-sdk/client-sns';
import { SendMessageCommand, type SQSClient } from '@aws-sdk/client-sqs';
import { isFifo, type SendRequest, type SendResult } from '@pulse/shared';
import { collectSqs } from '../discovery/sqs.js';

export class TargetNotFoundError extends Error {
  constructor() {
    super('Ese recurso no existe en LocalStack. Vuelve a descubrir la arquitectura.');
    this.name = 'TargetNotFoundError';
  }
}

interface Outgoing {
  body: string;
  groupId?: string;
  /** FIFO sin deduplicación por contenido la pide: una por envío, así nunca se descarta. */
  deduplicationId?: string;
}

/** Lo que necesita el envío de LocalStack. Separado para probarlo sin LocalStack. */
export interface SendPorts {
  topicExists: (arn: string) => Promise<boolean>;
  queueUrl: (arn: string) => Promise<string | null>;
  publish: (topicArn: string, message: Outgoing) => Promise<string>;
  enqueue: (queueUrl: string, message: Outgoing) => Promise<string>;
}

export function awsSendPorts(clients: { sns: SNSClient; sqs: SQSClient }): SendPorts {
  return {
    topicExists: async (arn) => {
      for await (const page of paginateListTopics({ client: clients.sns }, {})) {
        if (page.Topics?.some((t) => t.TopicArn === arn)) return true;
      }
      return false;
    },
    queueUrl: async (arn) => {
      const queues = await collectSqs(clients.sqs, ['QueueArn']);
      return queues.find((q) => q.attributes.QueueArn === arn)?.url ?? null;
    },
    publish: async (topicArn, m) => {
      const res = await clients.sns.send(
        new PublishCommand({
          TopicArn: topicArn,
          Message: m.body,
          MessageGroupId: m.groupId,
          MessageDeduplicationId: m.deduplicationId,
        }),
      );
      return res.MessageId ?? '';
    },
    enqueue: async (queueUrl, m) => {
      const res = await clients.sqs.send(
        new SendMessageCommand({
          QueueUrl: queueUrl,
          MessageBody: m.body,
          MessageGroupId: m.groupId,
          MessageDeduplicationId: m.deduplicationId,
        }),
      );
      return res.MessageId ?? '';
    },
  };
}

export async function sendMessage(
  ports: SendPorts,
  request: SendRequest,
  newId: () => string = randomUUID,
): Promise<SendResult> {
  const message: Outgoing = { body: request.body };
  if (isFifo(request.target)) {
    if (request.groupId !== undefined) message.groupId = request.groupId;
    message.deduplicationId = newId();
  }
  if (request.action === 'sns-publish') {
    if (!(await ports.topicExists(request.target))) throw new TargetNotFoundError();
    return { messageId: await ports.publish(request.target, message) };
  }
  const url = await ports.queueUrl(request.target);
  if (url === null) throw new TargetNotFoundError();
  return { messageId: await ports.enqueue(url, message) };
}
