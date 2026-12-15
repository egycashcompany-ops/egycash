// The limits a caller of `outboundFetch` puts on a call: a deadline the test clock can move, a race
// that cannot outlive it, and a body reader that stops at its cap instead of after it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ResponseTooLargeError,
  deadline,
  isAbortError,
  raceAbort,
  readCappedText,
} from './outbound-limits';

afterEach(() => {
  vi.useRealTimers();
});

/** A response whose body arrives in the given chunks, recording whether it was cancelled. */
const streamed = (
  chunks: string[],
  headers: Record<string, string> = {},
): { response: Response; cancelled: () => boolean; pulled: () => number } => {
  let cancelled = false;
  let pulled = 0;
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = chunks[pulled];
      pulled += 1;
      if (next === undefined) controller.close();
      else controller.enqueue(encoder.encode(next));
    },
    cancel() {
      cancelled = true;
    },
  });
  return {
    response: new Response(body, { headers }),
    cancelled: () => cancelled,
    pulled: () => pulled,
  };
};

describe('deadline', () => {
  it('aborts with a TimeoutError when the global clock passes it', () => {
    vi.useFakeTimers();
    const { signal } = deadline(5_000);
    vi.advanceTimersByTime(4_999);
    expect(signal.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(signal.aborted).toBe(true);
    expect(isAbortError(signal.reason)).toBe(true);
  });

  it('never fires once cleared', () => {
    vi.useFakeTimers();
    const { signal, clear } = deadline(1_000);
    clear();
    vi.advanceTimersByTime(10_000);
    expect(signal.aborted).toBe(false);
  });
});

describe('raceAbort', () => {
  it('passes the value through when the work finishes first', async () => {
    const { signal, clear } = deadline(1_000);
    await expect(raceAbort(Promise.resolve(['1.2.3.4']), signal)).resolves.toEqual(['1.2.3.4']);
    clear();
  });

  it('rejects as soon as the deadline passes, however long the work would take', async () => {
    vi.useFakeTimers();
    const { signal } = deadline(2_000);
    const never = new Promise<string[]>(() => undefined);
    const raced = raceAbort(never, signal);
    vi.advanceTimersByTime(2_000);
    await expect(raced).rejects.toSatisfy(isAbortError);
  });

  it('rejects at once on a signal already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(raceAbort(Promise.resolve(1), controller.signal)).rejects.toSatisfy(isAbortError);
  });
});

describe('readCappedText', () => {
  it('reads a body under the cap, as UTF-8', async () => {
    const { response } = streamed(['{"name":', '"تجربة"}']);
    expect(await readCappedText(response, 1024)).toBe('{"name":"تجربة"}');
  });

  it('refuses before reading when content-length is over the cap', async () => {
    const { response, pulled, cancelled } = streamed(['x'.repeat(10)], {
      'content-length': '2048',
    });
    await expect(readCappedText(response, 1024)).rejects.toBeInstanceOf(ResponseTooLargeError);
    expect(pulled()).toBeLessThanOrEqual(1);
    expect(cancelled()).toBe(true);
  });

  it('cancels the stream as soon as the bytes read pass the cap — it does not drain it', async () => {
    const { response, cancelled, pulled } = streamed(['a'.repeat(600), 'b'.repeat(600), 'c', 'd']);
    await expect(readCappedText(response, 1024)).rejects.toBeInstanceOf(ResponseTooLargeError);
    expect(cancelled()).toBe(true);
    expect(pulled()).toBeLessThan(4);
  });

  it('reads exactly the cap', async () => {
    const { response } = streamed(['a'.repeat(512), 'b'.repeat(512)]);
    expect((await readCappedText(response, 1024)).length).toBe(1024);
  });

  it('reads an empty body as the empty string', async () => {
    expect(await readCappedText(new Response(null), 10)).toBe('');
  });
});
