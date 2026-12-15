// What `outboundFetch` deliberately leaves to its callers: how long to wait, and how much to read.
//
// The door (outbound.ts) decides WHERE a request may go. It has no timeout and no size cap, because
// those belong to the call: a mailbox poll, a short link and a registry lookup each have their own
// sense of "too slow" and "too big". Until now each caller wrote its own deadline and none capped a
// body — `short-link-resolver.ts` never reads one, and the fuel-card thumbnails only compare a
// byteLength after the whole body is already in memory. These are the shared pieces:
//
//   · `deadline(ms)` — an AbortSignal on the GLOBAL timer, so a spec under fake timers can move it
//     (`AbortSignal.timeout` runs on a clock the test cannot advance);
//   · `raceAbort(promise, signal)` — for work that takes no signal of its own, a DNS lookup above
//     all, so it cannot outlive the deadline it was started under;
//   · `readCappedText(response, maxBytes)` — refuses up front when `content-length` says too much,
//     otherwise reads the stream and CANCELS it the moment it passes the cap, so a hostile or
//     broken server cannot make this process hold more than the cap in memory.

/** A body longer than the caller agreed to read. */
export class ResponseTooLargeError extends Error {
  constructor(readonly maxBytes: number) {
    super(`response larger than ${String(maxBytes)} bytes`);
    this.name = 'ResponseTooLargeError';
  }
}

const abortError = (): DOMException => new DOMException('The operation was aborted', 'AbortError');

/** True for the errors an aborted signal or a passed deadline produce. */
export const isAbortError = (error: unknown): boolean =>
  (error instanceof Error || error instanceof DOMException) &&
  (error.name === 'AbortError' || error.name === 'TimeoutError');

/**
 * A signal that aborts after `ms`, with a `TimeoutError` reason, on the global timer. `clear` must
 * be called when the work ends, so a finished call leaves no timer holding the process open.
 */
export const deadline = (ms: number): { signal: AbortSignal; clear(): void } => {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new DOMException('The deadline passed', 'TimeoutError'));
  }, ms);
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
};

/** Rejects with an `AbortError` as soon as `signal` aborts, whatever `promise` does. */
export const raceAbort = <T>(promise: Promise<T>, signal: AbortSignal): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      // The abandoned work may still settle later; a rejection then must not go unhandled.
      promise.catch(() => undefined);
      reject(abortError());
      return;
    }
    const onAbort = (): void => {
      promise.catch(() => undefined);
      reject(abortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error instanceof Error ? error : new Error('rejected'));
      },
    );
  });

/**
 * The body as UTF-8 text, never more than `maxBytes` of it. Throws `ResponseTooLargeError` before
 * reading when the declared length is over the cap, and as soon as the bytes read pass it otherwise
 * (the stream is cancelled, not drained).
 */
export const readCappedText = async (response: Response, maxBytes: number): Promise<string> => {
  const declared = Number(response.headers.get('content-length') ?? NaN);
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new ResponseTooLargeError(maxBytes);
  }
  const body = response.body;
  if (body === null) return '';
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new ResponseTooLargeError(maxBytes);
    }
    chunks.push(value);
  }
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8').decode(joined);
};
