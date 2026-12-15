import { parseDelayedPayload } from '../src/delayed-payload';

describe('parseDelayedPayload', () => {
  it('reads the body and headers, ignoring the nonce', () => {
    const member = JSON.stringify({ nonce: 'n', body: '{"id":1}', headers: '{}' });
    expect(parseDelayedPayload(member)).toEqual({ body: '{"id":1}', headers: '{}' });
  });

  it('accepts an empty body', () => {
    expect(parseDelayedPayload('{"body":"","headers":"{}"}')).toEqual({ body: '', headers: '{}' });
  });

  it.each(['not-json', 'null', '42', '{"nonce":"n"}', '{"body":"b"}', '{"body":1,"headers":"{}"}'])(
    'returns undefined for a member it did not write (%s)',
    (member) => {
      expect(parseDelayedPayload(member)).toBeUndefined();
    },
  );
});
