import {
  DelayStamp,
  Envelope,
  type Serializer,
  TransportError,
  type TransportInterface,
} from '@schally/nestjs-messenger';
import { ConformanceMessage } from '@schally/nestjs-messenger/testing';
import { Redis } from 'ioredis';
import {
  delay,
  deleteStream,
  DSN,
  makeTransport,
  neverRetry,
  receiveOne,
  uniqueStream,
} from './redis-harness';

/** Drop one named client from the server side, as a crash or a network loss would. */
async function killConnection(admin: Redis, name: string): Promise<void> {
  const clients = String(await admin.client('LIST')).split('\n');
  const id = clients.find((line) => line.includes(` name=${name} `))?.match(/^id=(\d+)/)?.[1];
  if (id === undefined) {
    throw new Error(`no Redis client named ${name}`);
  }
  await admin.client('KILL', 'ID', id);
}

/** Poll until the condition holds; resolves to false if it still does not after the timeout. */
async function waitFor(
  condition: () => boolean | Promise<boolean>,
  timeoutMs = 5000,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await condition()) {
      return true;
    }
    await delay(1);
  }
  return false;
}

describe('RedisStreamsTransport (delayed messages)', () => {
  it.each<[string, (transport: TransportInterface, admin: Redis, name: string) => Promise<void>]>([
    [
      'it is closed',
      async (transport, admin, name) => {
        await transport.close();
        // A due time in the future is a claim: a message close() did not wait for.
        expect(await admin.zcount(`${name}:delayed`, Date.now(), '+inf')).toBe(0);
      },
    ],
    ['its connection is lost', (_transport, admin, name) => killConnection(admin, name)],
  ])(
    'loses no delayed message when %s while moving them to the stream',
    async (_case, interrupt) => {
      const stream = uniqueStream();
      const producer = makeTransport(stream);
      const ids = Array.from({ length: 150 }, (_, index) => `delayed-${index.toString()}`);
      for (const id of ids) {
        await producer.send(new Envelope(new ConformanceMessage(id)).with(new DelayStamp(1)));
      }
      await producer.close();
      await delay(20); // every message is now due

      const received = new Set<string>();
      const consume = async (transport: TransportInterface, signal: AbortSignal): Promise<void> => {
        for await (const envelope of transport.get(signal)) {
          received.add((envelope.message as ConformanceMessage).id);
          await transport.ack(envelope);
        }
      };
      const admin = new Redis(DSN);
      const interrupted = makeTransport(stream, {
        claimIdleMs: 200,
        redisOptions: {
          connectionName: stream,
          retryStrategy: neverRetry,
        },
      });
      // The loop may end with a connection error; only the messages matter here.
      const consuming = Promise.allSettled([consume(interrupted, new AbortController().signal)]);
      expect(await waitFor(async () => (await admin.xlen(stream)) > 0)).toBe(true);
      await interrupt(interrupted, admin, stream);
      await consuming;
      await interrupted.close();

      const successor = makeTransport(stream, { claimIdleMs: 1 });
      const controller = new AbortController();
      const finishing = consume(successor, controller.signal);
      await waitFor(() => received.size === ids.length);
      controller.abort();
      await finishing;

      expect(received.size).toBe(ids.length);
      admin.disconnect();
      await successor.close();
      await deleteStream(stream);
    },
  );

  it('keeps delayed messages in the set when they cannot be appended to the stream', async () => {
    const stream = uniqueStream();
    const transport = makeTransport(stream);
    await transport.send(new Envelope(new ConformanceMessage('creates the group')));
    await transport.ack(await receiveOne(transport));
    const admin = new Redis(DSN);
    await admin.set(stream, 'not-a-stream'); // XADD will fail with WRONGTYPE
    for (const id of ['a', 'b', 'c']) {
      await transport.send(new Envelope(new ConformanceMessage(id)).with(new DelayStamp(1)));
    }
    await delay(20);

    await expect(receiveOne(transport)).rejects.toBeInstanceOf(TransportError);

    expect(await admin.zcard(`${stream}:delayed`)).toBe(3);
    admin.disconnect();
    await transport.close();
    await deleteStream(stream);
  });

  it('moves each delayed message once when two consumers share the backlog', async () => {
    const stream = uniqueStream();
    const consumers = [makeTransport(stream), makeTransport(stream)] as const;
    const ids = Array.from({ length: 100 }, (_, index) => `delayed-${index.toString()}`);
    for (const id of ids) {
      await consumers[0].send(new Envelope(new ConformanceMessage(id)).with(new DelayStamp(1)));
    }
    await delay(20);

    const received: string[] = [];
    const controller = new AbortController();
    const consuming = consumers.map(async (transport) => {
      for await (const envelope of transport.get(controller.signal)) {
        received.push((envelope.message as ConformanceMessage).id);
        await transport.ack(envelope);
      }
    });
    await waitFor(() => new Set(received).size === ids.length);
    await delay(50); // leave time for a duplicate to show up
    controller.abort();
    await Promise.all(consuming);

    expect(received.toSorted()).toEqual(ids.toSorted());
    await Promise.all(consumers.map((transport) => transport.close()));
    await deleteStream(stream);
  });

  it('keeps delivering from the stream while delayed messages cannot be moved', async () => {
    const stream = uniqueStream();
    const transport = makeTransport(stream);
    const admin = new Redis(DSN);
    await admin.set(`${stream}:delayed`, 'not-a-sorted-set'); // claiming will fail with WRONGTYPE
    await transport.send(new Envelope(new ConformanceMessage('immediate')));

    const received = await receiveOne(transport);
    expect((received.message as ConformanceMessage).id).toBe('immediate');
    await transport.ack(received);

    // With nothing left to deliver, the failure is reported instead of hidden.
    await expect(receiveOne(transport)).rejects.toBeInstanceOf(TransportError);
    admin.disconnect();
    await transport.close();
    await deleteStream(stream);
  });

  it('delivers a delayed body with special characters unchanged', async () => {
    const stream = uniqueStream();
    const rawBody: Serializer = {
      encode: () => ({ body: 'café "\\\n\u0000 \u{1F600} \uD800', headers: {} }),
      decode: ({ body }) => new Envelope(new ConformanceMessage(body)),
    };
    const transport = makeTransport(stream, { serializer: rawBody });
    await transport.send(new Envelope(new ConformanceMessage('x')).with(new DelayStamp(1)));

    const received = await receiveOne(transport);

    // The same U+FFFD replacement UTF-8 encoding applies to a message sent without a delay.
    expect((received.message as ConformanceMessage).id).toBe('café "\\\n\u0000 \u{1F600} �');
    await transport.ack(received);
    await transport.close();
    await deleteStream(stream);
  });

  it('discards unreadable members of the delayed set and still delivers real ones', async () => {
    const stream = uniqueStream();
    const transport = makeTransport(stream);
    const admin = new Redis(DSN);
    const foreign = ['not-json', '42', '{"nonce":"n"}', '{"body":"b","headers":1}'];
    await admin.zadd(`${stream}:delayed`, ...foreign.flatMap((member) => [0, member]));
    await transport.send(new Envelope(new ConformanceMessage('real')).with(new DelayStamp(1)));

    const received = await receiveOne(transport);

    expect((received.message as ConformanceMessage).id).toBe('real');
    expect(await admin.zcard(`${stream}:delayed`)).toBe(0);
    admin.disconnect();
    await transport.ack(received);
    await transport.close();
    await deleteStream(stream);
  });
});
