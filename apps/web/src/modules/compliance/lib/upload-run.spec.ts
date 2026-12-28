// Several files into a folder at once: what a pick keeps, how the files are sent, what stopping does
// and how the refusals are said.
import { describe, expect, it } from 'vitest';
import { translate } from '../../../platform/localization/i18n';
import { failureText, listNames, readPick, startRun, type RunProgress } from './upload-run';

const fileOf = (name: string, size = 100, lastModified = 1): File =>
  ({ name, size, lastModified }) as File;
const A = fileOf('عقد.pdf');
const B = fileOf('policy.docx', 300);
const C = fileOf('rates.xlsx', 600);

const ar = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);
const en = (key: string, params?: Record<string, string | number>): string =>
  translate('en', key, params);

type Send = Parameters<typeof startRun>[1];
const run = async (files: File[], send: Send) => {
  const seen: RunProgress[] = [];
  const ended = await startRun(files, send, (now) => seen.push(now)).ended;
  return { ...ended, seen };
};
const tick = (): Promise<unknown> => new Promise((done) => setTimeout(done));

describe('what a pick keeps', () => {
  it('is the PDF, Word and Excel files, in order, and the names of the rest', () => {
    expect(readPick([A, fileOf('photo.png'), B, fileOf('notes'), C])).toEqual({
      kept: [A, B, C],
      refused: ['photo.png', 'notes'],
    });
  });

  it('is a file once when it was picked twice, and two files that only share a name', () => {
    const again = fileOf(A.name, A.size, A.lastModified);
    const newer = fileOf(A.name, A.size, 2);
    expect(readPick([A, again, newer]).kept).toEqual([A, newer]);
  });
});

describe('sending the files', () => {
  it('sends each by itself, the next only once the one before has its answer', async () => {
    const log: string[] = [];
    const { failed, left, stopped } = await run([A, B, C], async (file) => {
      log.push(`> ${file.name}`);
      await Promise.resolve();
      log.push(`< ${file.name}`);
    });
    expect(log).toEqual([A, B, C].flatMap(({ name }) => [`> ${name}`, `< ${name}`]));
    expect({ failed, left, stopped }).toEqual({ failed: [], left: [], stopped: false });
  });

  it('goes on past a file the server refuses, and keeps that one with its reason', async () => {
    const reason = new Error('refused');
    const tried: File[] = [];
    const { failed, left } = await run([A, B, C], (file) => {
      tried.push(file);
      return file === B ? Promise.reject(reason) : Promise.resolve();
    });
    expect(tried).toEqual([A, B, C]);
    expect(failed).toEqual([{ file: B, error: reason }]);
    expect(left).toEqual([B]);
  });

  it('counts the files that went up and the bytes of all of them, up to 100', async () => {
    const { seen } = await run([A, B, C], (file, { onProgress }) => {
      onProgress(50);
      onProgress(100);
      return file === B ? Promise.reject(new Error('refused')) : Promise.resolve();
    });
    // 100 + 300 + 600 bytes: A is a tenth of the run, B three, C six. B counts as passed, not sent.
    expect(seen).toEqual([
      { sent: 0, percent: 5 },
      { sent: 0, percent: 10 },
      { sent: 1, percent: 10 },
      { sent: 1, percent: 25 },
      { sent: 1, percent: 40 },
      { sent: 1, percent: 40 },
      { sent: 1, percent: 70 },
      { sent: 1, percent: 100 },
      { sent: 2, percent: 100 },
    ]);
  });

  it('counts no share of empty files', async () => {
    const { seen } = await run([fileOf('empty.pdf', 0)], () => Promise.resolve());
    expect(seen).toEqual([{ sent: 1, percent: 0 }]);
  });
});

describe('stopping', () => {
  /** A send that ends only when it is cancelled, or when `answer` is called. */
  const waiting = (gone: number) => {
    const held: { answer: () => void; signal: AbortSignal | null } = {
      answer: () => undefined,
      signal: null,
    };
    const send: Send = (_file, { signal, onProgress }) =>
      new Promise((resolve, reject) => {
        held.answer = () => resolve(undefined);
        held.signal = signal;
        signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
        onProgress(gone);
      });
    return { held, send };
  };

  it('cancels the file on its way, starts no other, and keeps them all — none as failed', async () => {
    const { held, send } = waiting(40);
    const tried: File[] = [];
    const { ended, stop } = startRun(
      [A, B, C],
      (file, options) => {
        tried.push(file);
        return file === A ? Promise.resolve() : send(file, options);
      },
      () => undefined,
    );
    await tick();
    stop();
    expect(held.signal?.aborted).toBe(true);
    expect(await ended).toEqual({ failed: [], left: [B, C], stopped: true });
    expect(tried).toEqual([A, B]);
  });

  it('waits for the answer of a file whose bytes have all left: the server may have it', async () => {
    const { held, send } = waiting(100);
    const { ended, stop } = startRun([A, B], send, () => undefined);
    await tick();
    stop();
    expect(held.signal?.aborted).toBe(false);
    held.answer();
    expect(await ended).toEqual({ failed: [], left: [B], stopped: true });
  });

  it('ends a file whose bytes start again after all: the server had taken nothing', async () => {
    // A sign-in that ran out: refused with all its bytes gone, and sent again from 0.
    let again = (): void => undefined;
    let signal: AbortSignal | null = null;
    const { ended, stop } = startRun(
      [A, B],
      (_file, options) =>
        new Promise((_resolve, reject) => {
          signal = options.signal;
          options.signal.addEventListener('abort', () =>
            reject(new DOMException('', 'AbortError')),
          );
          options.onProgress(100);
          again = () => options.onProgress(0);
        }),
      () => undefined,
    );
    await tick();
    stop();
    expect(signal).toMatchObject({ aborted: false });
    again();
    expect(signal).toMatchObject({ aborted: true });
    // Cancelled with its bytes still here: nothing to warn of.
    expect(await ended).toEqual({ failed: [], left: [A, B], stopped: true });
  });

  it('waits for a file nothing was reported of yet: a small one is gone before the first report', async () => {
    let report = (_percent: number): void => undefined;
    let signal: AbortSignal | null = null;
    const { ended, stop } = startRun(
      [A, B],
      (_file, options) => {
        ({ signal } = options);
        report = options.onProgress;
        return new Promise(() => undefined);
      },
      () => undefined,
    );
    stop();
    expect(signal).toMatchObject({ aborted: false });
    // Its first report says some of it is still here.
    report(40);
    expect(signal).toMatchObject({ aborted: true });
    expect(await ended).toEqual({ failed: [], left: [A, B], stopped: true });
  });

  it('is over at once when cancelled, whatever the sender still waits for', async () => {
    // A sign-in being renewed: refused with its bytes gone, back at 0, deaf to the signal.
    const seen: RunProgress[] = [];
    let report = (_percent: number): void => undefined;
    const { ended, stop } = startRun(
      [A, B],
      (_file, options) => {
        report = options.onProgress;
        options.onProgress(100);
        options.onProgress(0);
        return new Promise(() => undefined);
      },
      (now) => seen.push(now),
    );
    stop();
    // The server refused it: nothing to warn of.
    expect(await ended).toEqual({ failed: [], left: [A, B], stopped: true });
    // And whatever is still said of it afterwards does not bring the bar back.
    const { length } = seen;
    report(100);
    expect(seen).toHaveLength(length);
  });

  it('cancels one that waits when told to, and says nobody knows if it is there', async () => {
    const { held, send } = waiting(100);
    const { ended, stop, cancel } = startRun([A, B], send, () => undefined);
    await tick();
    stop();
    // Stopping twice is stopping: only `cancel` gives up on the server.
    stop();
    expect(held.signal?.aborted).toBe(false);
    cancel();
    expect(held.signal?.aborted).toBe(true);
    expect(await ended).toEqual({
      failed: [{ file: A, error: expect.any(DOMException) as unknown, unanswered: true }],
      left: [A, B],
      stopped: true,
    });
  });
});

describe('what the alert says', () => {
  const reasonOf = ({ error }: { error: unknown }): string => (error as Error).message;
  const lost = { file: A, error: new Error('لا يوجد اتصال') };
  const lostToo = { file: B, error: new Error('لا يوجد اتصال') };
  const wrong = { file: C, error: new Error('المحتوى لا يطابق') };

  it('is nothing when nothing failed', () => {
    expect(failureText([], 2, reasonOf, ar)).toBeNull();
  });

  it('is the reason alone while the list holds one file', () => {
    expect(failureText([wrong], 1, reasonOf, ar)).toBe('المحتوى لا يطابق');
  });

  it('is a line per reason, naming its files, while the list holds several', () => {
    expect(failureText([lost, wrong, lostToo], 3, reasonOf, ar)).toBe(
      `${listNames([A.name, B.name], ar)} — لكل ملف: لا يوجد اتصال\n${listNames([C.name], ar)}: المحتوى لا يطابق`,
    );
    // One failed, and the list holds others: it is still named.
    expect(failureText([wrong], 2, reasonOf, ar)).toBe(
      `${listNames([C.name], ar)}: المحتوى لا يطابق`,
    );
  });

  it('lists names each in its own marks and its own direction, as the language lists', () => {
    const names = ['a.png', 'صورة.jpg'];
    expect(listNames(names, ar)).toBe('«\u2068a.png\u2069»، «\u2068صورة.jpg\u2069»');
    expect(listNames(names, en)).toBe('«\u2068a.png\u2069», «\u2068صورة.jpg\u2069»');
  });
});
