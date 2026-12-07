// Acciones que el usuario lanza desde el detalle de un recurso (ADR 0009): publicar en SNS,
// enviar a SQS, invocar una Lambda, poner un evento en EventBridge y subir un objeto a S3. Antes
// de actuar se busca el destino en LocalStack: solo se llega a lo que existe, nunca a un ARN
// cualquiera. Si el destino no está, no se hace nada.
import { randomUUID } from 'node:crypto';
import { ListEventBusesCommand, PutEventsCommand } from '@aws-sdk/client-eventbridge';
import { InvokeCommand, paginateListFunctions } from '@aws-sdk/client-lambda';
import { ListBucketsCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { paginateListTopics, PublishCommand } from '@aws-sdk/client-sns';
import { SendMessageCommand } from '@aws-sdk/client-sqs';
import {
  isFifo,
  type ActionRequest,
  type ActionResult,
  type PutEventRequest,
  type PutObjectRequest,
} from '@pulse/shared';
import { unqualifiedFunctionArn } from '../discovery/arn.js';
import type { AwsClients } from '../discovery/clients.js';
import { bucketArn } from '../discovery/s3.js';
import { collectSqs } from '../discovery/sqs.js';

export class TargetNotFoundError extends Error {
  constructor() {
    super('Ese recurso no existe en LocalStack. Vuelve a descubrir la arquitectura.');
    this.name = 'TargetNotFoundError';
  }
}

/** LocalStack ha contestado, pero no ha aceptado la acción (un evento rechazado, por ejemplo). */
export class ActionRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ActionRejectedError';
  }
}

/** Lo que devuelve una Lambda se recorta: la ventana solo lo enseña. */
export const MAX_OUTPUT_CHARS = 64 * 1024;

const clip = (text: string) =>
  text.length > MAX_OUTPUT_CHARS ? `${text.slice(0, MAX_OUTPUT_CHARS)}\n… (recortado)` : text;

export interface Outgoing {
  body: string;
  groupId?: string;
  /** FIFO sin deduplicación por contenido la pide: una por envío, así nunca se descarta. */
  deduplicationId?: string;
}

export interface Invocation {
  requestId: string;
  /** `Unhandled` o `Handled` si la función ha fallado. */
  functionError?: string;
  payload: string;
  /** El final del log, ya decodificado. */
  logs?: string;
}

/** Lo que necesitan las acciones de LocalStack. Separado para probarlo sin LocalStack. */
export interface ActionPorts {
  topicExists: (arn: string) => Promise<boolean>;
  queueUrl: (arn: string) => Promise<string | null>;
  functionExists: (arn: string) => Promise<boolean>;
  busExists: (arn: string) => Promise<boolean>;
  /** El nombre del bucket con ese ARN, o `null` si no existe. */
  bucketName: (arn: string) => Promise<string | null>;
  publish: (topicArn: string, message: Outgoing) => Promise<string>;
  enqueue: (queueUrl: string, message: Outgoing) => Promise<string>;
  invoke: (functionArn: string, payload: string) => Promise<Invocation>;
  putEvent: (busArn: string, event: Omit<PutEventRequest, 'action' | 'target'>) => Promise<string>;
  putObject: (
    bucket: string,
    object: Omit<PutObjectRequest, 'action' | 'target'>,
  ) => Promise<string>;
}

export function awsActionPorts(clients: AwsClients): ActionPorts {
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
    functionExists: async (arn) => {
      for await (const page of paginateListFunctions({ client: clients.lambda }, {})) {
        const found = page.Functions?.some(
          (f) => f.FunctionArn && unqualifiedFunctionArn(f.FunctionArn) === arn,
        );
        if (found) return true;
      }
      return false;
    },
    busExists: async (arn) => {
      let NextToken: string | undefined;
      do {
        const page = await clients.events.send(new ListEventBusesCommand({ NextToken }));
        if (page.EventBuses?.some((b) => b.Arn === arn)) return true;
        NextToken = page.NextToken;
      } while (NextToken);
      return false;
    },
    bucketName: async (arn) => {
      const { Buckets } = await clients.s3.send(new ListBucketsCommand({}));
      return Buckets?.find((b) => b.Name && bucketArn(b.Name) === arn)?.Name ?? null;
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
    invoke: async (functionArn, payload) => {
      const res = await clients.lambdaInvoke.send(
        new InvokeCommand({
          FunctionName: functionArn,
          InvocationType: 'RequestResponse',
          LogType: 'Tail',
          Payload: new TextEncoder().encode(payload),
        }),
      );
      const invocation: Invocation = {
        requestId: res.$metadata.requestId ?? '',
        payload: res.Payload ? new TextDecoder().decode(res.Payload) : '',
      };
      if (res.FunctionError) invocation.functionError = res.FunctionError;
      if (res.LogResult) invocation.logs = Buffer.from(res.LogResult, 'base64').toString('utf8');
      return invocation;
    },
    putEvent: async (busArn, e) => {
      const res = await clients.events.send(
        new PutEventsCommand({
          Entries: [
            { EventBusName: busArn, Source: e.source, DetailType: e.detailType, Detail: e.detail },
          ],
        }),
      );
      const entry = res.Entries?.[0];
      if (!entry?.EventId) {
        throw new ActionRejectedError(
          `EventBridge ha rechazado el evento (${entry?.ErrorCode ?? 'sin motivo'})`,
        );
      }
      return entry.EventId;
    },
    putObject: async (bucket, o) => {
      const res = await clients.s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: o.key,
          Body: o.body,
          ContentType: o.contentType,
        }),
      );
      return res.ETag ?? '';
    },
  };
}

async function requireTarget(found: Promise<boolean>): Promise<void> {
  if (!(await found)) throw new TargetNotFoundError();
}

export async function runAction(
  ports: ActionPorts,
  request: ActionRequest,
  newId: () => string = randomUUID,
): Promise<ActionResult> {
  switch (request.action) {
    case 'sns-publish':
    case 'sqs-send': {
      const message: Outgoing = { body: request.body };
      if (isFifo(request.target)) {
        if (request.groupId !== undefined) message.groupId = request.groupId;
        message.deduplicationId = newId();
      }
      if (request.action === 'sns-publish') {
        await requireTarget(ports.topicExists(request.target));
        return { id: await ports.publish(request.target, message) };
      }
      const url = await ports.queueUrl(request.target);
      if (url === null) throw new TargetNotFoundError();
      return { id: await ports.enqueue(url, message) };
    }
    case 'lambda-invoke': {
      await requireTarget(ports.functionExists(request.target));
      const run = await ports.invoke(request.target, request.payload);
      const result: ActionResult = { id: run.requestId, output: clip(run.payload) };
      if (run.functionError !== undefined) result.failed = true;
      if (run.logs !== undefined) result.logs = run.logs;
      return result;
    }
    case 'events-put': {
      await requireTarget(ports.busExists(request.target));
      const { source, detailType, detail } = request;
      return { id: await ports.putEvent(request.target, { source, detailType, detail }) };
    }
    case 's3-put': {
      const bucket = await ports.bucketName(request.target);
      if (bucket === null) throw new TargetNotFoundError();
      const { key, body, contentType } = request;
      return { id: await ports.putObject(bucket, { key, body, contentType }) };
    }
  }
}

/** El texto principal de la acción, para anotar su tamaño en el log (nunca su contenido). */
export function payloadOf(request: ActionRequest): string {
  switch (request.action) {
    case 'sns-publish':
    case 'sqs-send':
    case 's3-put':
      return request.body;
    case 'lambda-invoke':
      return request.payload;
    case 'events-put':
      return request.detail;
  }
}
