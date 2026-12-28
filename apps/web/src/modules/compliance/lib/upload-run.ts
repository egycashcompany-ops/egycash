// Several files into a folder at once — «إمكانية إن يكون فى رفع لأكثر من ملف مره واحده بدل ملف ملف».
// What a pick keeps, how the files are sent and how the refusals are said, apart from the dialog so a
// spec reaches them without a browser.
//
// The files go ONE AFTER ANOTHER, each its own request to the route that has always taken one: the
// server answers for each file by itself, so one it refuses does not take the others with it.
import { complianceKindOf } from '@ecms/contracts';
import { type UploadProgressOptions } from '../../../shared/lib/api-client';

type Translate = (key: string, params?: Record<string, string | number>) => string;

const sameFile = (a: File, b: File): boolean =>
  a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;

/**
 * What the picker's list keeps: the PDF, Word and Excel files, each once — a file picked twice is
 * one file — and the names of those that are none of the three, for the field to say.
 */
export const readPick = (picked: readonly File[]): { kept: File[]; refused: string[] } => {
  const kept: File[] = [];
  const refused: string[] = [];
  for (const file of picked) {
    if (complianceKindOf(file.name) === null) refused.push(file.name);
    else if (!kept.some((other) => sameFile(other, file))) kept.push(file);
  }
  return { kept, refused };
};

export interface FailedFile {
  file: File;
  error: unknown;
  /** Cancelled after all its bytes had left: it may be in the folder, and nobody can say. */
  unanswered?: true;
}

/** How far a run has gone: the files in the folder by now, and the bytes of all of them, 0–100. */
export interface RunProgress {
  sent: number;
  percent: number;
}

/**
 * How a run ended. `left` is every file not known to have gone up — failed, cancelled or never
 * started — in the order they were picked; `stopped`, that it was asked to end early.
 */
export interface RunEnd {
  failed: FailedFile[];
  left: File[];
  stopped: boolean;
}

/** A run under way: how it ends, and the way to end it early. */
export interface UploadRun {
  ended: Promise<RunEnd>;
  /**
   * Stop: no other file starts, and the one on its way is cancelled — unless its bytes have all left.
   * That one is waited for, since the server may already have it and offering it again would put it in
   * the folder twice. Asked a second time, it is cancelled all the same — nobody is held by a server
   * that does not answer — and kept among the failed as `unanswered`.
   */
  stop: () => void;
}

/** Send each file in turn. One that fails is kept with its reason, and the next one goes. */
export const startRun = (
  files: readonly File[],
  send: (file: File, options: Required<UploadProgressOptions>) => Promise<unknown>,
  onProgress: (now: RunProgress) => void,
): UploadRun => {
  const total = files.reduce((bytes, file) => bytes + file.size, 0);
  let stopped = false;
  let current: { controller: AbortController; allOut: boolean } | null = null;

  const sendAll = async (): Promise<RunEnd> => {
    const failed: FailedFile[] = [];
    const left: File[] = [];
    let sent = 0;
    let before = 0;
    for (const file of files) {
      if (stopped) {
        left.push(file);
        continue;
      }
      const own = { controller: new AbortController(), allOut: false };
      current = own;
      const report = (percent: number): void => {
        const bytes = before + (file.size * percent) / 100;
        onProgress({ sent, percent: total === 0 ? 0 : Math.round((bytes / total) * 100) });
      };
      try {
        await send(file, {
          signal: own.controller.signal,
          onProgress: (percent) => {
            own.allOut = percent >= 100;
            // Back from 100: the server took nothing — the sign-in had run out — and the bytes are
            // to leave again (`uploadWithProgress`). A stop that was waiting for them ends it here.
            if (stopped && !own.allOut) own.controller.abort();
            report(percent);
          },
        });
        sent += 1;
      } catch (error) {
        left.push(file);
        if (!own.controller.signal.aborted) failed.push({ file, error });
        else if (own.allOut) failed.push({ file, error, unanswered: true });
      }
      report(100);
      before += file.size;
    }
    return { failed, left, stopped };
  };

  return {
    ended: sendAll(),
    stop: () => {
      if (stopped || current?.allOut === false) current?.controller.abort();
      stopped = true;
    },
  };
};

/**
 * File names as a sentence lists them, each in its own marks and isolated in its own direction: two
 * Latin names side by side in an Arabic line would otherwise run together, the second one first.
 */
export const listNames = (names: readonly string[], t: Translate): string =>
  names.map((name) => `«\u2068${name}\u2069»`).join(t('common.validation.separator'));

/**
 * What the alert says of the files that failed: with one file in the list, its reason alone; with
 * several, a line per reason, naming the files it is about — a lost connection fails every file
 * after it for the same reason, said once. A reason speaks of one file, so one shared by several is
 * said «of each».
 */
export const failureText = (
  failed: readonly FailedFile[],
  listed: number,
  reasonOf: (failure: FailedFile) => string,
  t: Translate,
): string | null => {
  if (failed.length === 0) return null;
  const byReason = new Map<string, string[]>();
  for (const failure of failed) {
    const reason = reasonOf(failure);
    byReason.set(reason, [...(byReason.get(reason) ?? []), failure.file.name]);
  }
  if (listed === 1) return [...byReason.keys()].join('\n');
  return [...byReason]
    .map(([reason, names]) =>
      names.length === 1
        ? `${listNames(names, t)}: ${reason}`
        : t('compliance.upload.failedEach', { names: listNames(names, t), reason }),
    )
    .join('\n');
};
