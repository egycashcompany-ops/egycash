// What a print says of itself, for every paper of the module (P4 plan §8.3; P5 plan §8.1): nothing over one
// that printed; the browser's blocked tab, for which nothing was asked; why no paper came; and of a paper of
// record that one more may have been counted, in place of the failure, by the number it has now. And the
// forms' one print at a time.
//
// The suite runs in node with no DOM: the door the tab opens by is mocked, and `usePaperPrint` is called over
// a React whose `useState` keeps the values it was given.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { ErrorCodes } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { openPrintWindow, writePrintWindow } from '../../../shared/lib/print-window';
import { toast } from '../../../shared/ui/toast/toast-store';
import { receiptPaper, receiptPreview } from '../goods-receipt-fixtures';
import { printGoodsReceiptPaper } from '../lib/goods-receipt-print';
import { printSupplierReturnPaper } from '../lib/supplier-return-print';
import { ar } from '../screen-fixtures';
import { returnPaper } from '../supplier-return-fixtures';
import { printFormAndSay, printRecordAndSay, usePaperPrint } from './paper-print';

const flags = vi.hoisted(() => [] as unknown[]);
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof ReactModule>()),
  useState: (initial: unknown) => [initial, (next: unknown) => void flags.push(next)],
}));
vi.mock('../../../shared/lib/print-window', () => ({
  openPrintWindow: vi.fn(),
  writePrintWindow: vi.fn(),
}));

const open = vi.mocked(openPrintWindow);
const written = vi.mocked(writePrintWindow);
const said = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
const tab = (closed = false): Window => ({ close: vi.fn(), closed }) as unknown as Window;

const WHY = 'سبب الرفض';
const MAYBE = (number: string): string => `ربما احتُسبت ${number}`;
const refused = new ApiError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 'x', 422);
const lost = new ApiError(ErrorCodes.INTERNAL, 'x', 503);

beforeEach(() => {
  flags.length = 0;
  said.mockClear();
  open.mockReset().mockReturnValue(tab());
  written.mockReset();
});

describe('a form', () => {
  const load = vi.fn(() => Promise.resolve(returnPaper()));
  const refusal = vi.fn((error: unknown) => (error === refused ? 'لا يُطبع' : 'خطأ آخر'));
  const print = (from: () => Promise<ReturnType<typeof returnPaper>> = load) =>
    printFormAndSay((labels) => printSupplierReturnPaper(from, labels), refusal, ar);
  beforeEach(() => {
    load.mockClear();
    refusal.mockClear();
  });

  it('says nothing over a paper that printed, in a tab of the reader’s words', async () => {
    expect(await print()).toEqual({ refused: false });
    expect(open).toHaveBeenCalledExactlyOnceWith(ar('common.loading'));
    for (const word of ['common.print', 'common.close'])
      expect(written.mock.lastCall?.[1], word).toContain(`>${ar(word)}</button>`);
    expect(said).not.toHaveBeenCalled();
  });

  it('says that the browser blocked its tab, for which nothing was asked', async () => {
    open.mockReturnValue(null);
    expect(await print()).toEqual({ refused: false });
    expect(load).not.toHaveBeenCalled();
    expect(said).toHaveBeenCalledExactlyOnceWith(
      ar('administration.rfqs.paper.failed'),
      ar('administration.rfqs.paper.popupBlocked'),
    );
  });

  it('says why no paper came, in its document’s words, and that its record is behind', async () => {
    expect(await print(() => Promise.reject(refused))).toEqual({ refused: true });
    expect(refusal).toHaveBeenCalledExactlyOnceWith(refused);
    expect(said).toHaveBeenCalledExactlyOnceWith(
      ar('administration.rfqs.paper.failed'),
      'لا يُطبع',
    );
  });
});

describe('a paper of record', () => {
  /** The document as its page holds it: posted, or a draft, which somebody may have posted since. */
  const posted = { counts: true, number: 'GRN-2026-000001' };
  const draft = { counts: false, number: null };
  /** What is said of a print that ended so. */
  const reason = async (
    load: () => Promise<ReturnType<typeof receiptPaper>>,
    held: { counts: boolean; number: string | null },
  ): Promise<unknown> => {
    said.mockClear();
    await printRecordAndSay(
      printGoodsReceiptPaper,
      load,
      { ...held, maybeCounted: MAYBE, refusal: () => WHY },
      ar,
    );
    return said.mock.lastCall?.[1];
  };

  it('says nothing once it printed, and why where it was refused', async () => {
    expect(await reason(() => Promise.resolve(receiptPaper()), posted)).toBeUndefined();
    expect(written).toHaveBeenCalledOnce();
    expect(await reason(() => Promise.reject(refused), posted)).toBe(WHY);
  });

  it('says that one no answer came to may have been counted, where its prints are', async () => {
    expect(await reason(() => Promise.reject(lost), posted)).toBe(MAYBE('GRN-2026-000001'));
    expect(await reason(() => Promise.reject(lost), draft)).toBe(WHY);
  });

  it('says so of one the server numbered whose tab was gone, by the number the paper has', async () => {
    const numbered = (): Promise<ReturnType<typeof receiptPaper>> =>
      Promise.resolve(receiptPaper({ number: 'GRN-2026-000002' }));
    open.mockReturnValue(tab(true));
    // Posted by somebody since: the page holds a draft, with no number to name it by.
    expect(await reason(numbered, draft)).toBe(MAYBE('GRN-2026-000002'));
    // A preview has no number: a tab closed before it is its reader's own affair.
    expect(await reason(() => Promise.resolve(receiptPreview()), posted)).toBeUndefined();
    open.mockReturnValue(tab());
    written.mockImplementation(() => {
      throw new Error('the tab is gone');
    });
    expect(await reason(numbered, draft)).toBe(MAYBE('GRN-2026-000002'));
    expect(await reason(() => Promise.resolve(receiptPreview()), posted)).toBe(WHY);
  });
});

describe('forms, one at a time', () => {
  const onRefused = vi.fn();
  /** The hook as a component would call it. */
  const drawing = <T>(hook: () => T): T => hook();
  const print = (one: () => Promise<{ refused: boolean }>): Promise<void> => {
    onRefused.mockClear();
    flags.length = 0;
    return drawing(() => usePaperPrint(onRefused)).print(one);
  };

  it('hold their buttons while one is out, and the record is read again after a refusal alone', async () => {
    let answer = (_answer: { refused: boolean }): void => undefined;
    const pressed = print(() => new Promise((resolve) => (answer = resolve)));
    expect(flags).toEqual([true]);
    answer({ refused: false });
    await pressed;
    expect(flags).toEqual([true, false]);
    expect(onRefused).not.toHaveBeenCalled();
    await print(() => Promise.resolve({ refused: true }));
    expect(onRefused).toHaveBeenCalledOnce();
  });

  it('give the buttons back whatever became of it', async () => {
    const broken = new Error('boom');
    await expect(print(() => Promise.reject(broken))).rejects.toBe(broken);
    expect(flags).toEqual([true, false]);
  });
});
