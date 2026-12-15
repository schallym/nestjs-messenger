import { randomUUID } from 'node:crypto';
import { type Envelope, JsonSerializer, type TransportInterface } from '@schally/nestjs-messenger';
import { ConformanceMessage } from '@schally/nestjs-messenger/testing';
import { Redis } from 'ioredis';
import { RedisStreamsTransport, type RedisStreamsTransportOptions } from '../src';

export const DSN = process.env.REDIS_DSN ?? 'redis://localhost:6379';

export function uniqueStream(): string {
  return `messenger:test:${randomUUID()}`;
}

export function makeTransport(
  stream: string,
  overrides: Partial<RedisStreamsTransportOptions> = {},
): RedisStreamsTransport {
  return new RedisStreamsTransport({
    dsn: DSN,
    stream,
    name: stream,
    serializer: new JsonSerializer([ConformanceMessage]),
    pollIntervalMs: 10,
    ...overrides,
  });
}

export async function deleteStream(stream: string): Promise<void> {
  const admin = new Redis(DSN);
  try {
    await admin.del(stream, `${stream}:delayed`);
  } finally {
    admin.disconnect();
  }
}

export async function receiveOne(
  transport: TransportInterface,
  timeoutMs = 5000,
): Promise<Envelope> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);
  timer.unref();
  try {
    for await (const envelope of transport.get(controller.signal)) {
      return envelope;
    }
    throw new Error('no message received within the timeout');
  } finally {
    controller.abort();
    clearTimeout(timer);
  }
}

/** An ioredis `retryStrategy` that gives up at once: returning no delay means "do not reconnect". */
export function neverRetry(): void {
  // no delay
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve();
    }, ms);
  });
}
