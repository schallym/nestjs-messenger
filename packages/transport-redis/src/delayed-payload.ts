/** What a member of the delayed set carries: an encoded envelope, headers still as JSON text. */
export interface DelayedPayload {
  readonly body: string;
  readonly headers: string;
}

/** Parse a member of the delayed set; `undefined` when something else wrote it. */
export function parseDelayedPayload(member: string): DelayedPayload | undefined {
  let payload: unknown;
  try {
    payload = JSON.parse(member);
  } catch {
    return undefined;
  }
  if (payload === null || typeof payload !== 'object') {
    return undefined;
  }
  const { body, headers } = payload as Partial<Record<keyof DelayedPayload, unknown>>;
  return typeof body === 'string' && typeof headers === 'string' ? { body, headers } : undefined;
}
