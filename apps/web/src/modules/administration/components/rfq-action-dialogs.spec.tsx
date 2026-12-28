// An RFQ's act dialogs, proven against what they render (P3 plan §9.4): the issue saying to how many
// it goes, the bidding's close, and the cancel, whose reason is asked by the status; each confirm in
// the act's own words; each press sent with the version of the record on the page; a refusal said
// whole in the dialog, a retired supplier by name, a line by its item and a bad source by its request
// too, each read from the record the press was made on; a record not read again yet, or that could not
// be, never called up to date; a 204 said as the outcome with what it means under it; and what the
// policy asks said under the issue and the close, holding back neither (P3.W2).
//
// The suite runs in node with no DOM, so nothing is pressed in a page. React's `useState` is replaced
// by one that keeps the dialog's failure and reason in `state`, and the frame and the reason's box are
// watched: a case runs the save as the confirm would, and draws the dialog again over what it left.
// `useEffect` keeps what each drawing would run, for the case that opens a dialog again.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import type * as FormModule from '../../../shared/ui/form';
import {
  ErrorCodes,
  type AdministrationRfqComparisonDto,
  type AdministrationRfqDetailDto,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { toast } from '../../../shared/ui/toast/toast-store';
import { ar, renderScreen, text } from '../screen-fixtures';
import {
  comparedQuotation,
  rfqComparison,
  rfqDetail,
  rfqDraft,
  rfqLine,
  rfqSource,
} from '../rfq-fixtures';
import * as rfqsApi from '../api/rfqs-api';
import type * as rfqsQueriesModule from '../api/rfqs-queries';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { isolatedLabel } from './PurchaseRequestAttachments';
import {
  CancelRfqDialog,
  CloseRfqBiddingDialog,
  IssueRfqDialog,
  rfqAlert,
  sayRfqOutcome,
} from './RfqActionDialogs';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
const state = vi.hoisted(() => ({
  /** What the dialog holds of a refused press. */
  failure: null as unknown,
  /** The dialog's own `useState(null)` is the first of a drawing, before the frame's. */
  asked: false,
  reason: '',
  /** The reason's box, as the last drawing drew it. */
  box: null as { onChange?: ((event: never) => void) | undefined } | null,
  /** The effects of the last drawing, the dialog's own first. */
  effects: [] as (() => unknown)[],
}));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useEffect: (effect: () => unknown) => void state.effects.push(effect),
    useState: (initial: unknown) => {
      if (initial === '') return [state.reason, (typed: string) => (state.reason = typed)];
      if (initial !== null || state.asked) return actual.useState(initial);
      state.asked = true;
      return [state.failure, (failure: unknown) => (state.failure = failure)];
    },
  };
});
vi.mock('../../../shared/ui/form', async (importOriginal) => {
  const actual = await importOriginal<typeof FormModule>();
  const { createElement } = await vi.importActual<typeof ReactModule>('react');
  return {
    ...actual,
    Textarea: (props: Parameters<typeof actual.Textarea>[0]) => {
      state.box = props;
      return createElement(actual.Textarea, props);
    },
  };
});
vi.mock('./AdministrationDialogFrame', async (importOriginal) => {
  const actual = await importOriginal<{ AdministrationDialogFrame: (props: never) => unknown }>();
  return { ...actual, AdministrationDialogFrame: vi.fn(actual.AdministrationDialogFrame) };
});
vi.mock('../api/rfqs-api', async (importOriginal) => ({
  ...(await importOriginal<typeof rfqsApi>()),
  issueRfq: vi.fn(),
  closeRfqBidding: vi.fn(),
  cancelRfq: vi.fn(),
}));

/** How the policy's figures were asked for — the RFQ, and when to read them again — and its answer. */
const askedFor = vi.hoisted(() => vi.fn());
const figuresRead = vi.hoisted(() => ({
  now: { data: undefined, error: null, isFetching: true } as object,
}));
vi.mock('../api/rfqs-queries', async (importOriginal) => ({
  ...(await importOriginal<typeof rfqsQueriesModule>()),
  useRfqComparison: (...asked: unknown[]) => {
    askedFor(...asked);
    return figuresRead.now;
  },
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'RfqActionDialogs.tsx'), 'utf8');

const P = 'administration.rfqs';
const t = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

type Dialog = (props: {
  open: boolean;
  onClose: () => void;
  rfq: AdministrationRfqDetailDto;
  unread: boolean;
  rereading: boolean;
}) => JSX.Element;

const drawn = (
  Which: Dialog,
  rfq: AdministrationRfqDetailDto,
  {
    unread = false,
    rereading = false,
    onClose = () => undefined,
    open = true,
  }: {
    unread?: boolean;
    rereading?: boolean;
    onClose?: () => void;
    open?: boolean;
  } = {},
): string => {
  state.asked = false;
  state.effects = [];
  return renderScreen({
    element: (
      <Which open={open} onClose={onClose} rfq={rfq} unread={unread} rereading={rereading} />
    ),
    route: '/',
    path: '/',
    keys: ['administrationRfq.view'],
  });
};

const refused = (code: string, details: { field: string; code: string }[]): ApiError =>
  new ApiError(
    code,
    'server english',
    422,
    details.map((detail) => ({ message: 'server english', ...detail })),
  );

/** What the dialog's frame draws in its alert box, or null while there is none. */
const alertBox = (html: string): string | null =>
  /data-administration-refusal=""[^>]*>([\s\S]*?)<\/(?:p|div)>/u.exec(html)?.[1] ?? null;

/** The alert of a press on `rfq` that `error` refused, while the record's last read answered. */
const said = (error: unknown, rfq: AdministrationRfqDetailDto): string | null =>
  rfqAlert({ error, rfq }, false, 'ar', t);

afterEach(() => {
  state.failure = null;
  state.reason = '';
});

describe('the issue', () => {
  it('says how many suppliers it goes to, and confirms in the act’s words', () => {
    const html = drawn(IssueRfqDialog, rfqDraft());
    expect(html).toContain(ar(`${P}.dialogs.issue.title`));
    expect(html).toContain(ar(`${P}.dialogs.issue.body`, { count: '2' }));
    expect(html).toContain(ar(`${P}.dialogs.issue.confirm`));
    // Nothing is checked here: the server names what is missing.
    expect(html).not.toContain('<textarea');
    expect(SOURCE).not.toContain('saveDisabled');
  });
});

describe('the bidding’s close', () => {
  it('confirms with the act’s name, beside a dismiss that is not the same word', () => {
    const html = drawn(CloseRfqBiddingDialog, rfqDetail());
    expect(html).toContain(ar(`${P}.dialogs.closeBidding.title`));
    expect(html).toContain(ar(`${P}.dialogs.closeBidding.body`));
    const buttons = [...html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/gu)].map((m) =>
      text(m[1] ?? ''),
    );
    expect(buttons).toEqual(
      expect.arrayContaining([ar('common.cancel'), ar(`${P}.acts.closeBidding`)]),
    );
    expect(buttons).not.toContain(ar('common.close'));
  });
});

describe('what the policy asks, under the issue and the close (P3.W2)', () => {
  const figures = (html: string): string =>
    text(/<p role="status"[^>]*>([\s\S]*?)<\/p>/u.exec(html)?.[1] ?? 'no figures');
  const bands = (...minimums: number[]): AdministrationRfqComparisonDto['quotationBands'] =>
    minimums.map((minimumQuotations, index) => ({
      upTo: index === minimums.length - 1 ? null : (index + 1) * 1000,
      minimumQuotations,
    }));
  const frame = vi.mocked(AdministrationDialogFrame);
  const reading = (
    data?: AdministrationRfqComparisonDto,
    { failed = false, isFetching = false } = {},
  ): void => {
    figuresRead.now = { data, error: failed ? new Error('offline') : null, isFetching };
  };
  afterEach(() => reading(undefined, { isFetching: true }));

  it('says the smallest minimum, and that it varies where the bands ask others', () => {
    const issue = (comparison: AdministrationRfqComparisonDto): string => {
      reading(comparison);
      return figures(drawn(IssueRfqDialog, rfqDraft()));
    };
    expect(issue(rfqComparison({ status: 'draft', quotationBands: bands(3, 3) }))).toBe(
      ar(`${P}.dialogs.minimum`, { count: '3' }),
    );
    expect(issue(rfqComparison({ status: 'draft', quotationBands: bands(2, 5) }))).toBe(
      ar(`${P}.dialogs.minimumVaries`, { count: '2' }),
    );
    // A policy may ask less of a larger award.
    expect(issue(rfqComparison({ status: 'draft', quotationBands: bands(3, 1) }))).toBe(
      ar(`${P}.dialogs.minimumVaries`, { count: '1' }),
    );
  });

  it('says before a close how many are valid, none included, and how many where that differs', () => {
    const close = (over: Partial<AdministrationRfqComparisonDto>): string => {
      reading(rfqComparison({ status: 'issued', quotationBands: bands(3), ...over }));
      return figures(drawn(CloseRfqBiddingDialog, rfqDetail()));
    };
    const minimum = ar(`${P}.dialogs.minimum`, { count: '3' });
    const valid = (count: string): string => ar(`${P}.dialogs.closeBidding.valid`, { count });
    expect(close({ validQuotations: 2 })).toBe(`${minimum} ${valid('2')}`);
    expect(close({ validQuotations: 0, quotations: [comparedQuotation({ valid: false })] })).toBe(
      `${minimum} ${valid('0')} ${ar(`${P}.dialogs.closeBidding.recorded`, { count: '1' })}`,
    );
    expect(close({ validQuotations: 0, quotations: [] })).toBe(`${minimum} ${valid('0')}`);
    // Ended while the dialog was open: nothing is asked of it, and the press says the rest.
    expect(close({ status: 'cancelled', quotationBands: null, validQuotations: null })).toBe('');
  });

  it('waits while it holds nothing, and says a read that failed over what it held too', () => {
    for (const [Which, rfq, words] of [
      [IssueRfqDialog, rfqDraft(), 'issue.minimumUnread'],
      [CloseRfqBiddingDialog, rfqDetail(), 'closeBidding.countsUnread'],
    ] as const) {
      reading(undefined, { isFetching: true });
      expect(figures(drawn(Which, rfq))).toBe(ar('common.loading'));
      const unread = ar(`${P}.dialogs.${words}`);
      for (const held of [undefined, rfqComparison()]) {
        reading(held, { failed: true });
        expect(figures(drawn(Which, rfq))).toBe(unread);
        // For information alone: neither holds the confirm, nor offers a retry that takes its focus.
        const drawing = frame.mock.lastCall?.[0];
        expect([drawing?.busy, drawing?.saveDisabled, drawing?.error]).toEqual([
          false,
          undefined,
          null,
        ]);
        expect(text(drawn(Which, rfq))).not.toContain(ar('common.retry'));
      }
      // Opened again after that: the read is out, so what is held stands until it answers.
      reading(rfqComparison(), { failed: true, isFetching: true });
      expect(figures(drawn(Which, rfq))).toContain(
        ar(`${P}.dialogs.minimumVaries`, { count: '1' }),
      );
    }
  });

  it('is read again at each opening, and not at all while the dialog is closed', () => {
    for (const [Which, rfq] of [
      [IssueRfqDialog, rfqDraft()],
      [CloseRfqBiddingDialog, rfqDetail()],
    ] as const) {
      askedFor.mockClear();
      drawn(Which, rfq, { open: false });
      expect(askedFor).not.toHaveBeenCalled();
      drawn(Which, rfq);
      expect(askedFor).toHaveBeenCalledWith('rfq-1', true, { refetchOnMount: 'always' });
    }
    askedFor.mockClear();
    drawn(CancelRfqDialog, rfqDetail());
    expect(askedFor).not.toHaveBeenCalled();
  });
});

describe('the cancel', () => {
  it('asks no reason for a draft, and requires one from the issue on', () => {
    expect(drawn(CancelRfqDialog, rfqDraft())).not.toContain('<textarea');
    for (const status of ['issued', 'evaluating'] as const) {
      const html = drawn(CancelRfqDialog, rfqDetail({ status }));
      expect(html, status).toContain('<textarea');
      expect(html, status).toContain(ar(`${P}.fields.cancelReason`));
    }
    expect(SOURCE).toContain(
      'body: { version: rfq.version, ...(needsReason ? { reason: reason.trim() } : {}) },',
    );
  });

  it('is the one danger confirm, beside «إغلاق» so «إلغاء» never stands twice', () => {
    const html = drawn(CancelRfqDialog, rfqDetail());
    expect(SOURCE.match(/saveVariant="danger"/gu)).toHaveLength(1);
    expect(html).toContain(`>${ar('common.close')}<`);
    expect(html).not.toContain(`>${ar('common.cancel')}<`);
  });
});

describe('a press', () => {
  const frame = vi.mocked(AdministrationDialogFrame);
  const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
  beforeEach(() => {
    frame.mockClear();
    success.mockClear();
  });
  /** The dialog drawn, and its save run as its confirm would run it. */
  const pressed = async (Which: Dialog, rfq: AdministrationRfqDetailDto): Promise<number> => {
    const onClose = vi.fn();
    drawn(Which, rfq, { onClose });
    await frame.mock.lastCall?.[0].onSave();
    return onClose.mock.calls.length;
  };

  it('sends the version of the record on the page, so one that moved is refused', async () => {
    const issue = vi.mocked(rfqsApi.issueRfq).mockResolvedValue(undefined);
    expect(await pressed(IssueRfqDialog, rfqDraft({ version: 7 }))).toBe(1);
    expect(issue).toHaveBeenCalledWith('rfq-1', { version: 7 });
    const close = vi.mocked(rfqsApi.closeRfqBidding).mockResolvedValue(undefined);
    expect(await pressed(CloseRfqBiddingDialog, rfqDetail({ version: 8 }))).toBe(1);
    expect(close).toHaveBeenCalledWith('rfq-1', { version: 8 });
    const cancel = vi.mocked(rfqsApi.cancelRfq).mockResolvedValue(undefined);
    await pressed(CancelRfqDialog, rfqDraft({ version: 9 }));
    expect(cancel).toHaveBeenLastCalledWith('rfq-1', { version: 9 });
    // The reason typed in its box, as the box hands it over.
    drawn(CancelRfqDialog, rfqDetail());
    state.box?.onChange?.({ target: { value: '  أُلغي الاحتياج ' } } as never);
    expect(drawn(CancelRfqDialog, rfqDetail())).toContain('  أُلغي الاحتياج </textarea>');
    // Each closes once it lands.
    expect(await pressed(CancelRfqDialog, rfqDetail({ version: 10 }))).toBe(1);
    expect(cancel).toHaveBeenLastCalledWith('rfq-1', { version: 10, reason: 'أُلغي الاحتياج' });
    expect(success.mock.calls.map(([title]) => title)).toEqual(
      ['issued', 'biddingClosed', 'cancelled', 'cancelled'].map((key) =>
        ar(`${P}.outcomes.${key}`),
      ),
    );
  });

  it('is held back on a cancel that needs a reason and has none, and on no other', () => {
    const missing = (rfq: AdministrationRfqDetailDto): boolean => {
      drawn(CancelRfqDialog, rfq);
      const save = vi.fn(() => Promise.resolve());
      frame.mock.lastCall?.[0].required.guard(save)();
      return save.mock.calls.length === 0;
    };
    expect(SOURCE).toContain("missing={required.isMissing('reason')}");
    state.reason = '   ';
    expect(missing(rfqDetail())).toBe(true);
    expect(missing(rfqDraft())).toBe(false);
    state.reason = 'أُلغي الاحتياج';
    expect(missing(rfqDetail())).toBe(false);
  });
});

describe('a refused press', () => {
  const DIALOGS = [
    [IssueRfqDialog, rfqDraft(), 'issueRfq'],
    [CloseRfqBiddingDialog, rfqDetail(), 'closeRfqBidding'],
    [CancelRfqDialog, rfqDetail(), 'cancelRfq'],
  ] as const;
  const frame = vi.mocked(AdministrationDialogFrame);
  /** The dialog drawn over `rfq`, and its press refused with `error`: it stays open. */
  const refusedOn = async (
    [Which, rfq, call]: (typeof DIALOGS)[number],
    error: ApiError,
    over: AdministrationRfqDetailDto = rfq,
  ): Promise<void> => {
    vi.mocked(rfqsApi[call]).mockRejectedValue(error);
    const onClose = vi.fn();
    expect(alertBox(drawn(Which, over, { onClose }))).toBeNull();
    await frame.mock.lastCall?.[0].onSave();
    expect(onClose).not.toHaveBeenCalled();
  };

  it('is said in each dialog’s own alert box, and nothing is before it', async () => {
    for (const dialog of DIALOGS) {
      state.failure = null;
      await refusedOn(dialog, new ApiError(ErrorCodes.STALE_DOCUMENT, 'server english', 409));
      expect(alertBox(drawn(dialog[0], dialog[1]))).toBe(ar(`${P}.refusals.stale`));
    }
    state.failure = null;
    await refusedOn(
      DIALOGS[0],
      refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [
        { field: 'lines', code: 'noLines' },
        { field: 'responseDueAt', code: 'missing' },
      ]),
    );
    expect(alertBox(drawn(IssueRfqDialog, rfqDraft()))).toBe(
      `${ar(`${P}.refusals.noLines`)} ${ar(`${P}.refusals.responseDueMissing`)}`,
    );
  });

  it('is taken back on the next press, and leaves the dialog its way out', () => {
    for (const [Which, rfq, call] of DIALOGS) {
      const failure = { error: new ApiError(ErrorCodes.STALE_DOCUMENT, 'x', 409), rfq };
      state.failure = failure;
      const onClose = vi.fn();
      drawn(Which, rfq, { onClose });
      expect(frame.mock.lastCall?.[0].onClose, call).toBe(onClose);
      vi.mocked(rfqsApi[call]).mockReturnValue(new Promise(() => undefined));
      void frame.mock.lastCall?.[0].onSave();
      expect(state.failure, call).toBeNull();
    }
    // No mutation is under way here: the confirm waits for the answer.
    for (const act of ['issue', 'closeBidding', 'cancel']) {
      expect(SOURCE).toContain(`busy={${act}.isPending || waits}`);
    }
  });

  it('is gone from a dialog that closed, and so is the reason, but after a moved version', () => {
    const closed = (Which: Dialog, rfq: AdministrationRfqDetailDto, error: ApiError): void => {
      state.failure = { error, rfq };
      state.reason = 'أُلغي الاحتياج';
      drawn(Which, rfq, { open: false });
      // The refusal's own effect, then the reason's.
      for (const effect of state.effects.slice(0, Which === CancelRfqDialog ? 2 : 1)) effect();
      expect(state.failure).toBeNull();
    };
    const moved = new ApiError(ErrorCodes.STALE_DOCUMENT, 'x', 409);
    for (const [Which, rfq] of DIALOGS) closed(Which, rfq, moved);
    // Its words send the reader to the page and back: the reason they typed is still there.
    expect(state.reason).toBe('أُلغي الاحتياج');
    closed(CancelRfqDialog, rfqDetail(), new ApiError(ErrorCodes.FORBIDDEN, 'x', 403));
    expect(state.reason).toBe('');
  });

  it('says nothing of a moved version, and waits, until the RFQ has been read again', async () => {
    const waits = (): boolean | undefined => frame.mock.lastCall?.[0].busy;
    for (const dialog of DIALOGS) {
      const [Which, rfq] = dialog;
      state.failure = null;
      await refusedOn(dialog, new ApiError(ErrorCodes.STALE_DOCUMENT, 'server english', 409));
      // The read before it may have failed: this one is still out.
      for (const unread of [false, true]) {
        expect(alertBox(drawn(Which, rfq, { rereading: true, unread }))).toBeNull();
        expect(waits()).toBe(true);
      }
      expect(alertBox(drawn(Which, rfq, { unread: true }))).toBe(ar(`${P}.refusals.staleUnread`));
      expect(waits()).toBe(false);
      // It answered: a later read, for a signal, leaves the words where they are, though it fail.
      const now = { ...rfq, version: rfq.version + 1 };
      for (const read of [{}, { rereading: true }, { unread: true }]) {
        expect(alertBox(drawn(Which, now, read))).toBe(ar(`${P}.refusals.stale`));
        expect(waits()).toBe(false);
      }
    }
    // Any other refusal says nothing of the page, so it waits for no read.
    state.failure = null;
    await refusedOn(
      DIALOGS[0],
      refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [{ field: 'lines', code: 'noLines' }]),
    );
    expect(alertBox(drawn(IssueRfqDialog, rfqDraft(), { rereading: true }))).toBe(
      ar(`${P}.refusals.noLines`),
    );
    expect(waits()).toBe(false);
  });

  it('never says the page shows the RFQ as it is now while it could not be read again', async () => {
    for (const dialog of DIALOGS) {
      state.failure = null;
      await refusedOn(dialog, new ApiError(ErrorCodes.STALE_DOCUMENT, 'server english', 409));
      const alert = alertBox(drawn(dialog[0], dialog[1], { unread: true }));
      expect(alert).toBe(ar(`${P}.refusals.staleUnread`));
      // It names the retry that stands above the record, by the button's own word.
      expect(alert).toContain(`«${ar('common.retry')}»`);
      // Read since: the page does show it now.
      expect(alertBox(drawn(dialog[0], dialog[1]))).toBe(ar(`${P}.refusals.stale`));
    }
    // Any other refusal is the same whether the record was read since or not.
    const [Which, rfq] = DIALOGS[0];
    state.failure = null;
    await refusedOn(
      DIALOGS[0],
      refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [{ field: 'lines', code: 'noLines' }]),
    );
    expect(alertBox(drawn(Which, rfq, { unread: true }))).toBe(ar(`${P}.refusals.noLines`));
  });

  it('names what was refused by the record it was made on, whatever the live one holds since', async () => {
    const pens = (over: Partial<Parameters<typeof rfqLine>[0]>) =>
      rfqLine({ lineId: 'd-2', itemName: { ar: 'أقلام جاف', en: 'Ballpoint pens' }, ...over });
    const before = {
      lines: [
        rfqLine(),
        pens({ sources: [rfqSource({ purchaseRequestNumber: 'PR-2026-000021' })] }),
      ],
    };
    // Another buyer takes the first line and the first supplier off while the dialog is open.
    const after = {
      lines: before.lines.slice(1),
      invitedSuppliers: rfqDraft().invitedSuppliers.slice(1),
    };
    const paper = isolatedLabel('ورق تصوير');
    for (const [Which, record, call] of DIALOGS) {
      for (const [error, words] of [
        [
          refused(ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE, [
            { field: 'lines.0.itemId', code: 'inactive' },
          ]),
          ar(`${P}.refusals.onItem`, { item: paper, words: ar(`${P}.refusals.itemInactive`) }),
        ],
        [
          refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [
            { field: 'lines.0.sources.0', code: 'notSourceable' },
          ]),
          ar(`${P}.refusals.onSource`, {
            item: paper,
            number: isolatedLabel('PR-2026-000014'),
            words: ar(`${P}.refusals.notSourceable`),
          }),
        ],
        [
          refused(ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE, [
            { field: 'supplierIds.0', code: 'inactive' },
          ]),
          ar(`${P}.refusals.supplierInactive`, { name: 'المورد الأول' }),
        ],
      ] as const) {
        state.failure = null;
        await refusedOn([Which, record, call] as (typeof DIALOGS)[number], error, {
          ...record,
          ...before,
        });
        expect(alertBox(drawn(Which, { ...record, ...after }))).toBe(words);
      }
    }
  });

  it('stays in the dialog: everything an issue lacks, in one alert', () => {
    const issue = refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [
      { field: 'subject', code: 'missing' },
      { field: 'supplierIds', code: 'noSuppliers' },
    ]);
    expect(said(issue, rfqDraft())).toBe(
      `${ar(`${P}.refusals.subjectMissing`)} ${ar(`${P}.refusals.noSuppliers`)}`,
    );
  });

  it('names a supplier retired since by the record’s own list', () => {
    const retired = refused(ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE, [
      { field: 'supplierIds.1', code: 'inactive' },
    ]);
    expect(said(retired, rfqDraft())).toBe(
      ar(`${P}.refusals.supplierInactive`, { name: 'المورد الثاني' }),
    );
    expect(said(retired, rfqDraft({ invitedSuppliers: [] }))).toBe(errorMessage(retired, 'ar'));
  });

  it('names a line by its item, and a bad source by its request too: the record numbers no line', () => {
    const rfq = rfqDraft({
      lines: [
        rfqLine(),
        rfqLine({
          lineId: 'd-2',
          itemName: { ar: 'أقلام جاف', en: 'Ballpoint pens' },
          sources: [
            rfqSource(),
            rfqSource({ prLineId: 'a-7', purchaseRequestNumber: 'PR-2026-000021' }),
            rfqSource({ prLineId: 'a-8', purchaseRequestNumber: null }),
          ],
        }),
      ],
    });
    const item = isolatedLabel('أقلام جاف');
    const retired = refused(ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE, [
      { field: 'lines.1.itemId', code: 'inactive' },
    ]);
    expect(said(retired, rfq)).toBe(
      ar(`${P}.refusals.onItem`, { item, words: ar(`${P}.refusals.itemInactive`) }),
    );
    const words = ar(`${P}.refusals.notSourceable`);
    const source = (at: number): ApiError =>
      refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [
        { field: `lines.1.sources.${String(at)}`, code: 'notSourceable' },
      ]);
    expect(said(source(1), rfq)).toBe(
      ar(`${P}.refusals.onSource`, { item, number: isolatedLabel('PR-2026-000021'), words }),
    );
    // A request that took no number, and a line the record never held.
    expect(said(source(2), rfq)).toBe(ar(`${P}.refusals.onItem`, { item, words }));
    expect(said(source(1), rfqDraft({ lines: [] }))).toBe(
      ar('administration.purchaseRequests.refusals.onLine', { n: '2', words }),
    );
  });

  it('says a moved version in the RFQ’s own words, and nothing before a refusal', () => {
    const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'moved', 409);
    expect(said(stale, rfqDraft())).toBe(ar(`${P}.refusals.stale`));
    expect(rfqAlert(null, false, 'ar', t)).toBeNull();
  });

  it('closes each dialog once the re-read RFQ no longer lists its act', () => {
    for (const act of ['issue', 'closeBidding', 'cancel']) {
      expect(SOURCE.replace(/\s+/gu, '')).toContain(
        `useClosedWhenActGone(open,failure,rfq,'${act}',t(\`\${P}.refusals.moved\`),onClose,`,
      );
    }
    // The reason is cleared on closing only, never by a re-read underneath.
    expect(SOURCE.match(/if \(open\) return;[\s\S]{0,200}?\}, \[open\]\);/gu)).toHaveLength(1);
  });
});

describe('what a press says once it lands', () => {
  const success = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
  beforeEach(() => success.mockClear());

  it('is the outcome, and on a 204 also that the RFQ is out of reach', () => {
    sayRfqOutcome(t, 'the outcome', rfqDetail());
    expect(success).toHaveBeenLastCalledWith('the outcome');
    sayRfqOutcome(t, 'the outcome', undefined);
    expect(success).toHaveBeenLastCalledWith('the outcome', ar(`${P}.outcomes.gone`));
    for (const outcome of ['issued', 'biddingClosed', 'cancelled']) {
      expect(SOURCE).toContain(`sayRfqOutcome(t, t(\`\${P}.outcomes.${outcome}\`), answered);`);
    }
  });
});
