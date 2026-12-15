import {
  TransportConnectionError,
  TransportError,
  TransportNotFoundError,
} from '@schally/nestjs-messenger';

/** Native socket error codes ioredis surfaces when the broker is unreachable. */
const CONNECTION_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EPIPE',
  'EAI_AGAIN',
]);

/**
 * How ioredis rejects commands it cannot deliver, depending on the retry, offline-queue,
 * pipelining and sentinel options. These errors carry no `code`; the socket error behind
 * them only reaches the client's `error` event. Timeouts are left out on purpose: the
 * broker may be reachable and the command may have run.
 */
const CONNECTION_ERROR_MESSAGES = [
  'Reached the max retries per request limit',
  'Connection is closed.',
  "Stream isn't writeable",
  'Command aborted due to connection close',
  'Command cannot be queued during a connection handoff',
  'All sentinels are unreachable',
];

/**
 * Deliberately duck-typed rather than `instanceof Error`: errors minted by Node's core
 * (e.g. the AggregateError of a refused connection) belong to the host realm, and an
 * `instanceof` check fails for them inside a vm (as under jest).
 */
function messageProperty(error: unknown): string | undefined {
  if (error !== null && typeof error === 'object' && 'message' in error) {
    const message: unknown = error.message;
    if (typeof message === 'string') {
      return message;
    }
  }
  return undefined;
}

function errorMessage(error: unknown): string {
  const message = messageProperty(error);
  return message !== undefined && message.length > 0 ? message : String(error);
}

function socketErrorCode(error: unknown): string | undefined {
  if (error !== null && typeof error === 'object' && 'code' in error) {
    const code: unknown = error.code;
    if (typeof code === 'string') {
      return code;
    }
  }
  return undefined;
}

function isConnectionError(error: unknown): boolean {
  const code = socketErrorCode(error);
  if (code !== undefined && CONNECTION_ERROR_CODES.has(code)) {
    return true;
  }
  const message = errorMessage(error);
  return CONNECTION_ERROR_MESSAGES.some((prefix) => message.startsWith(prefix));
}

/** Whether a Redis error signals that the consumer group already exists (idempotent create). */
export function isBusyGroupError(error: unknown): boolean {
  return messageProperty(error)?.includes('BUSYGROUP') ?? false;
}

/**
 * Wraps a raw ioredis/native error into the typed hierarchy so middlewares (e.g. the
 * retry strategy) can branch on the error type. Connection failures become
 * {@link TransportConnectionError}, a missing consumer group becomes
 * {@link TransportNotFoundError}, everything else a generic {@link TransportError}.
 * An already-typed error is returned unchanged.
 */
export function mapRedisError(operation: string, error: unknown): TransportError {
  if (error instanceof TransportError) {
    return error;
  }
  const message = `Redis transport failed during "${operation}": ${errorMessage(error)}`;
  if (isConnectionError(error)) {
    return new TransportConnectionError(message, { cause: error });
  }
  if (errorMessage(error).startsWith('NOGROUP')) {
    return new TransportNotFoundError(message, { cause: error });
  }
  return new TransportError(message, { cause: error });
}
