import {
  Envelope,
  JsonSerializer,
  TransportConnectionError,
  TransportError,
  TransportMessageIdStamp,
} from '@schally/nestjs-messenger';
import {
  ConformanceMessage,
  runTransportConformanceTests,
} from '@schally/nestjs-messenger/testing';
import { Redis, type RedisOptions } from 'ioredis';
import { RedisStreamsTransport } from '../src';
import {
  delay,
  deleteStream,
  DSN,
  makeTransport,
  neverRetry,
  receiveOne,
  uniqueStream,
} from './redis-harness';

// Full transport contract against a real Redis (the dev:brokers / CI Redis service).
runTransportConformanceTests({
  name: 'RedisStreamsTransport',
  createTransport: () => {
    const stream = uniqueStream();
    const transport = makeTransport(stream);
    return Promise.resolve({
      transport,
      cleanup: async () => {
        await transport.close();
        await deleteStream(stream);
      },
    });
  },
  capabilities: { delayedDelivery: true, listable: true },
});

describe('RedisStreamsTransport (implementation specifics)', () => {
  it('constructs with all defaults and with every option specified', async () => {
    const minimal = new RedisStreamsTransport({ dsn: DSN, stream: uniqueStream() });
    await minimal.close();

    const full = new RedisStreamsTransport({
      dsn: DSN,
      stream: uniqueStream(),
      name: 'custom-name',
      group: 'custom-group',
      consumer: 'custom-consumer',
      serializer: new JsonSerializer([ConformanceMessage]),
      delayKey: 'custom:delayed',
      claimIdleMs: 100,
      pollIntervalMs: 20,
      readBatchSize: 5,
    });
    await full.close();
  });

  it('still delivers messages when redisOptions carries the resp3 reply mapping', async () => {
    const stream = uniqueStream();
    // Typed as the full RedisOptions, so `replyMapping` slips past the Omit on the option.
    const redisOptions: RedisOptions = { replyMapping: 'resp3' };
    const transport = makeTransport(stream, { redisOptions });
    await transport.send(new Envelope(new ConformanceMessage('legacy-shape')));

    const received = await receiveOne(transport);

    expect((received.message as ConformanceMessage).id).toBe('legacy-shape');
    await transport.ack(received);
    await transport.close();
    await deleteStream(stream);
  });

  it('throws when acking an envelope without a TransportMessageIdStamp', async () => {
    const stream = uniqueStream();
    const transport = makeTransport(stream);

    await expect(transport.ack(new Envelope(new ConformanceMessage('x')))).rejects.toBeInstanceOf(
      TransportError,
    );

    await transport.close();
    await deleteStream(stream);
  });

  it('refuses to send once the transport is closing', async () => {
    const stream = uniqueStream();
    const transport = makeTransport(stream);
    await transport.close();

    await expect(transport.send(new Envelope(new ConformanceMessage('x')))).rejects.toBeInstanceOf(
      TransportError,
    );
    await deleteStream(stream);
  });

  it('maps a failed Redis command to a typed TransportError', async () => {
    const stream = uniqueStream();
    const transport = makeTransport(stream);
    const admin = new Redis(DSN);
    await admin.set(stream, 'not-a-stream'); // wrong type: XADD will fail with WRONGTYPE
    admin.disconnect();

    await expect(transport.send(new Envelope(new ConformanceMessage('x')))).rejects.toBeInstanceOf(
      TransportError,
    );

    await transport.close();
    await deleteStream(stream);
  });

  // Real ioredis against a port nothing listens on: the mapping matches ioredis's own
  // messages, so these are what catch an upgrade that rewords them.
  it.each<[string, RedisOptions]>([
    ['retries are exhausted', { maxRetriesPerRequest: 0 }],
    ['the client gave up reconnecting', { retryStrategy: neverRetry }],
    ['the offline queue is disabled', { enableOfflineQueue: false }],
  ])(
    'reports an outage as a TransportConnectionError and still closes when %s',
    async (_case, redisOptions) => {
      const transport = makeTransport(uniqueStream(), {
        dsn: 'redis://127.0.0.1:1',
        redisOptions,
      });

      await expect(
        transport.send(new Envelope(new ConformanceMessage('x'))),
      ).rejects.toBeInstanceOf(TransportConnectionError);
      await expect(transport.close()).resolves.toBeUndefined();
    },
  );

  it('stops reconnecting once closed during an outage', async () => {
    const retryStrategy = jest.fn(() => 10);
    const transport = makeTransport(uniqueStream(), {
      dsn: 'redis://127.0.0.1:1',
      redisOptions: { enableOfflineQueue: false, retryStrategy },
    });
    await delay(100);
    expect(retryStrategy).toHaveBeenCalled(); // it was reconnecting before the close

    await transport.close();
    retryStrategy.mockClear();
    await delay(200);

    expect(retryStrategy).not.toHaveBeenCalled();
  });

  it('maps a failure while ensuring the consumer group to a TransportError', async () => {
    const stream = uniqueStream();
    const transport = makeTransport(stream);
    const admin = new Redis(DSN);
    await admin.set(stream, 'not-a-stream'); // XGROUP CREATE will fail with WRONGTYPE
    admin.disconnect();

    const controller = new AbortController();
    const consuming = (async () => {
      for await (const _envelope of transport.get(controller.signal)) {
        // unreachable: ensureGroup fails first
      }
    })();

    await expect(consuming).rejects.toBeInstanceOf(TransportError);
    controller.abort();
    await transport.close();
    await deleteStream(stream);
  });

  it('discards foreign stream entries (missing body or headers) and still delivers real ones', async () => {
    const stream = uniqueStream();
    const transport = makeTransport(stream);
    const admin = new Redis(DSN);
    await admin.xadd(stream, '*', 'foreign', 'payload'); // no body, no headers
    await admin.xadd(stream, '*', 'body', '{}'); // body but no headers
    admin.disconnect();
    await transport.send(new Envelope(new ConformanceMessage('real')));

    const received = await receiveOne(transport);

    expect((received.message as ConformanceMessage).id).toBe('real');
    await transport.ack(received);
    await transport.close();
    await deleteStream(stream);
  });

  it('discards a poison entry (undecodable content) instead of looping, and delivers real ones', async () => {
    const stream = uniqueStream();
    const transport = makeTransport(stream);
    const admin = new Redis(DSN);
    // Well-formed fields, but undecodable: an unregistered message type...
    await admin.xadd(
      stream,
      '*',
      'body',
      '{}',
      'headers',
      JSON.stringify({ 'X-Message-Type': 'GhostMessage', 'X-Message-Stamps': '[]' }),
    );
    // ...and non-JSON headers.
    await admin.xadd(stream, '*', 'body', '{}', 'headers', 'not-json');
    admin.disconnect();
    await transport.send(new Envelope(new ConformanceMessage('real')));

    const received = await receiveOne(transport);

    expect((received.message as ConformanceMessage).id).toBe('real');
    await transport.ack(received);
    await transport.close();
    await deleteStream(stream);
  });

  it('lists and finds stored messages without consuming them, and ack deletes them', async () => {
    const stream = uniqueStream();
    const transport = makeTransport(stream);
    await transport.send(new Envelope(new ConformanceMessage('a')));
    await transport.send(new Envelope(new ConformanceMessage('b')));

    const collect = async (limit?: number): Promise<Envelope[]> => {
      const out: Envelope[] = [];
      for await (const envelope of transport.list(limit)) {
        out.push(envelope);
      }
      return out;
    };

    const listed = await collect();
    expect(listed.map((e) => (e.message as ConformanceMessage).id)).toStrictEqual(['a', 'b']);
    // list() must surface the transport id so the failure CLI can target a message.
    const idA = listed[0]?.last(TransportMessageIdStamp)?.id;
    expect(typeof idA).toBe('string');

    // The explicit-limit branch (vs. the default COUNT) caps the rows.
    expect(await collect(1)).toHaveLength(1);

    // find() returns the same envelope; a missing id resolves to undefined.
    const found = await transport.find(String(idA));
    expect((found?.message as ConformanceMessage).id).toBe('a');
    expect(await transport.find('0-0')).toBeUndefined();

    // ack deletes the entry (XACK + XDEL), so it no longer appears in list().
    await transport.ack(found ?? new Envelope(new ConformanceMessage('unreachable')));
    const remaining = await collect();
    expect(remaining.map((e) => (e.message as ConformanceMessage).id)).toStrictEqual(['b']);

    await transport.close();
    await deleteStream(stream);
  });

  it('list() skips entries it cannot decode instead of failing the whole listing', async () => {
    const stream = uniqueStream();
    const transport = makeTransport(stream);
    const admin = new Redis(DSN);
    await admin.xadd(stream, '*', 'foreign', 'payload'); // no body, no headers
    await admin.xadd(stream, '*', 'body', '{}', 'headers', 'not-json'); // poison entry
    admin.disconnect();
    await transport.send(new Envelope(new ConformanceMessage('real')));

    const listed: Envelope[] = [];
    for await (const envelope of transport.list()) {
      listed.push(envelope);
    }

    expect(listed.map((e) => (e.message as ConformanceMessage).id)).toStrictEqual(['real']);
    await transport.close();
    await deleteStream(stream);
  });

  it('reclaims a message left pending by a stalled consumer', async () => {
    const stream = uniqueStream();
    const stalled = makeTransport(stream, { consumer: 'stalled', claimIdleMs: 30_000 });
    const reaper = makeTransport(stream, { consumer: 'reaper', claimIdleMs: 10 });
    await stalled.send(new Envelope(new ConformanceMessage('orphan')));

    // The stalled consumer reads the message (now pending for it) but never acks.
    const readByStalled = await receiveOne(stalled);
    expect((readByStalled.message as ConformanceMessage).id).toBe('orphan');

    await delay(150); // comfortably exceed the reaper's claim-idle threshold, even under load

    // The reaper reclaims and re-delivers the orphaned message.
    const reclaimed = await receiveOne(reaper);
    expect((reclaimed.message as ConformanceMessage).id).toBe('orphan');

    await reaper.ack(reclaimed);
    await stalled.ack(readByStalled); // no-op XACK; releases the stalled consumer's in-flight bookkeeping
    await stalled.close();
    await reaper.close();
    await deleteStream(stream);
  });

  it('stops yielding mid-batch once the signal aborts between entries', async () => {
    const stream = uniqueStream();
    const transport = makeTransport(stream);
    // Both messages sent before consuming so a single XREADGROUP batch holds them.
    await transport.send(new Envelope(new ConformanceMessage('first')));
    await transport.send(new Envelope(new ConformanceMessage('second')));

    const controller = new AbortController();
    const iterator = transport.get(controller.signal)[Symbol.asyncIterator]();
    const first = await iterator.next();
    if (first.done === true) {
      throw new Error('expected the first batched entry to be yielded');
    }
    expect((first.value.message as ConformanceMessage).id).toBe('first');

    controller.abort();

    // The generator must re-check the signal between entries of the same batch: the
    // second entry is never yielded and stays in the consumer group's pending list.
    const second = await iterator.next();
    expect(second.done).toBe(true);

    await transport.ack(first.value);
    await transport.close();
    await deleteStream(stream);
  });

  it('stops yielding mid-batch once close() has resolved between entries', async () => {
    const stream = uniqueStream();
    const transport = makeTransport(stream);
    await transport.send(new Envelope(new ConformanceMessage('first')));
    await transport.send(new Envelope(new ConformanceMessage('second')));

    const controller = new AbortController();
    const iterator = transport.get(controller.signal)[Symbol.asyncIterator]();
    const first = await iterator.next();
    if (first.done === true) {
      throw new Error('expected the first batched entry to be yielded');
    }

    // close() starts while entry 1 is in flight and blocks on the drain; acking entry 1
    // releases it. The generator is still suspended at the yield inside the batch loop.
    const closePromise = transport.close();
    await transport.ack(first.value);
    await closePromise;

    // Resuming the iterator after close() resolved must not deliver entry 2 (its ack
    // would hit the quit connection and re-populate inFlight after the drain).
    const second = await iterator.next();
    expect(second.done).toBe(true);

    await deleteStream(stream);
  });

  it('close() waits until every in-flight message is settled, not just the first one', async () => {
    const stream = uniqueStream();
    const transport = makeTransport(stream);
    await transport.send(new Envelope(new ConformanceMessage('first')));
    await transport.send(new Envelope(new ConformanceMessage('second')));

    // Pull both entries of the batch without settling either: two messages in flight.
    const controller = new AbortController();
    const iterator = transport.get(controller.signal)[Symbol.asyncIterator]();
    const first = await iterator.next();
    const second = await iterator.next();
    if (first.done === true || second.done === true) {
      throw new Error('expected both batched entries to be yielded');
    }

    let closed = false;
    const closePromise = (async () => {
      await transport.close();
      closed = true;
    })();

    // Settling one of two in-flight messages must not release the drain. The pause gives a
    // wrongly released close() time to complete; a correct one stays blocked regardless.
    await transport.ack(first.value);
    await delay(50);
    expect(closed).toBe(false);

    await transport.ack(second.value);
    await closePromise;
    expect(closed).toBe(true);

    // Batch exhausted and closing: the iterator ends instead of polling the quit connection.
    const afterClose = await iterator.next();
    expect(afterClose.done).toBe(true);
    await deleteStream(stream);
  });
});
