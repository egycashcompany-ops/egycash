// An RFQ's act dialogs, proven against what they render (P3 plan §9.4): the issue saying to how many
// it goes, the bidding's close, and the cancel, whose reason is asked by the status; each confirm in
// the act's own words; each press sent with the version of the record on the page; a refusal said
// whole in the dialog, a retired supplier by name, a line by its item and a bad source by its request
// too; and a 204 said as the outcome with what it means under it.
//
// The suite runs in node with no DOM, so nothing can be pressed: for a refused press React's
// `useState` is replaced by one that starts the failure as `state.failure`, and the frame is watched,
// so that its save can be run as the press would run it.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ReactModule from 'react';
import { ErrorCodes, type AdministrationRfqDetailDto } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { toast } from '../../../shared/ui/toast/toast-store';
import { ar, renderScreen, text } from '../screen-fixtures';
import { rfqDetail, rfqDraft, rfqLine, rfqSource } from '../rfq-fixtures';
import * as rfqsApi from '../api/rfqs-api';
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
const state = vi.hoisted(() => ({ failure: null as unknown, reason: '' }));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof ReactModule>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      if (initial === '') return actual.useState(state.reason);
      // The dialog's own state is the first that starts at null, before the frame's.
      if (initial !== null || state.failure === null) return actual.useState(initial);
      const { failure } = state;
      state.failure = null;
      return actual.useState(failure);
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

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'RfqActionDialogs.tsx'), 'utf8');

const P = 'administration.rfqs';
const t = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

type Dialog = (props: {
  open: boolean;
  onClose: () => void;
  rfq: AdministrationRfqDetailDto;
}) => JSX.Element;

const drawn = (Which: Dialog, rfq: AdministrationRfqDetailDto): string =>
  renderScreen({
    element: <Which open onClose={() => undefined} rfq={rfq} />,
    route: '/',
    path: '/',
    keys: ['administrationRfq.view'],
  });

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
  const said = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
  beforeEach(() => {
    frame.mockClear();
    said.mockClear();
  });
  /** The dialog drawn, and its save run as its confirm would run it. */
  const pressed = async (Which: Dialog, rfq: AdministrationRfqDetailDto): Promise<void> => {
    drawn(Which, rfq);
    await frame.mock.lastCall?.[0].onSave();
  };

  it('sends the version of the record on the page, so one that moved is refused', async () => {
    const issue = vi.mocked(rfqsApi.issueRfq).mockResolvedValue(undefined);
    await pressed(IssueRfqDialog, rfqDraft({ version: 7 }));
    expect(issue).toHaveBeenCalledWith('rfq-1', { version: 7 });
    const close = vi.mocked(rfqsApi.closeRfqBidding).mockResolvedValue(undefined);
    await pressed(CloseRfqBiddingDialog, rfqDetail({ version: 8 }));
    expect(close).toHaveBeenCalledWith('rfq-1', { version: 8 });
    const cancel = vi.mocked(rfqsApi.cancelRfq).mockResolvedValue(undefined);
    await pressed(CancelRfqDialog, rfqDraft({ version: 9 }));
    expect(cancel).toHaveBeenLastCalledWith('rfq-1', { version: 9 });
    state.reason = '  أُلغي الاحتياج ';
    await pressed(CancelRfqDialog, rfqDetail({ version: 10 }));
    expect(cancel).toHaveBeenLastCalledWith('rfq-1', { version: 10, reason: 'أُلغي الاحتياج' });
    expect(said.mock.calls.map(([title]) => title)).toEqual(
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
    state.reason = '   ';
    expect(missing(rfqDetail())).toBe(true);
    expect(missing(rfqDraft())).toBe(false);
    state.reason = 'أُلغي الاحتياج';
    expect(missing(rfqDetail())).toBe(false);
  });
});

describe('a refused press', () => {
  it('is said in each dialog’s own alert box, and nothing is before it', () => {
    const dialogs = [
      [IssueRfqDialog, rfqDraft()],
      [CloseRfqBiddingDialog, rfqDetail()],
      [CancelRfqDialog, rfqDetail()],
    ] as const;
    for (const [Which, rfq] of dialogs) {
      expect(alertBox(drawn(Which, rfq))).toBeNull();
      state.failure = new ApiError(ErrorCodes.STALE_DOCUMENT, 'server english', 409);
      expect(alertBox(drawn(Which, rfq))).toBe(ar(`${P}.refusals.stale`));
    }
    state.failure = refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [
      { field: 'lines', code: 'noLines' },
      { field: 'responseDueAt', code: 'missing' },
    ]);
    expect(alertBox(drawn(IssueRfqDialog, rfqDraft()))).toBe(
      `${ar(`${P}.refusals.noLines`)} ${ar(`${P}.refusals.responseDueMissing`)}`,
    );
  });

  it('stays in the dialog: everything an issue lacks, in one alert', () => {
    const issue = refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [
      { field: 'subject', code: 'missing' },
      { field: 'supplierIds', code: 'noSuppliers' },
    ]);
    expect(rfqAlert(issue, rfqDraft(), 'ar', t)).toBe(
      `${ar(`${P}.refusals.subjectMissing`)} ${ar(`${P}.refusals.noSuppliers`)}`,
    );
  });

  it('names a supplier retired since by the record’s own list', () => {
    const retired = refused(ErrorCodes.ADMINISTRATION_REFERENCE_INACTIVE, [
      { field: 'supplierIds.1', code: 'inactive' },
    ]);
    expect(rfqAlert(retired, rfqDraft(), 'ar', t)).toBe(
      ar(`${P}.refusals.supplierInactive`, { name: 'المورد الثاني' }),
    );
    expect(rfqAlert(retired, rfqDraft({ invitedSuppliers: [] }), 'ar', t)).toBe(
      errorMessage(retired, 'ar'),
    );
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
    expect(rfqAlert(retired, rfq, 'ar', t)).toBe(
      ar(`${P}.refusals.onItem`, { item, words: ar(`${P}.refusals.itemInactive`) }),
    );
    const words = ar(`${P}.refusals.notSourceable`);
    const source = (at: number): ApiError =>
      refused(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, [
        { field: `lines.1.sources.${String(at)}`, code: 'notSourceable' },
      ]);
    expect(rfqAlert(source(1), rfq, 'ar', t)).toBe(
      ar(`${P}.refusals.onSource`, { item, number: isolatedLabel('PR-2026-000021'), words }),
    );
    // A request that took no number, and a line the record no longer holds.
    expect(rfqAlert(source(2), rfq, 'ar', t)).toBe(ar(`${P}.refusals.onItem`, { item, words }));
    expect(rfqAlert(source(1), rfqDraft({ lines: [] }), 'ar', t)).toBe(
      ar('administration.purchaseRequests.refusals.onLine', { n: '2', words }),
    );
  });

  it('says a moved version in the RFQ’s own words, and nothing before a refusal', () => {
    const stale = new ApiError(ErrorCodes.STALE_DOCUMENT, 'moved', 409);
    expect(rfqAlert(stale, rfqDraft(), 'ar', t)).toBe(ar(`${P}.refusals.stale`));
    expect(rfqAlert(null, rfqDraft(), 'ar', t)).toBeNull();
  });

  it('closes each dialog once the re-read RFQ no longer lists its act', () => {
    for (const act of ['issue', 'closeBidding', 'cancel']) {
      expect(SOURCE).toContain(
        `useClosedWhenActGone(open, failure, rfq, '${act}', t(\`\${P}.refusals.moved\`), onClose);`,
      );
    }
    // Cleared on opening only, never by a re-read underneath.
    expect(SOURCE.match(/\}, \[open\]\);/gu)).toHaveLength(3);
  });
});

describe('what a press says once it lands', () => {
  const said = vi.spyOn(toast, 'success').mockImplementation(() => 'toast');
  beforeEach(() => said.mockClear());

  it('is the outcome, and on a 204 also that the RFQ is out of reach', () => {
    sayRfqOutcome(t, 'the outcome', rfqDetail());
    expect(said).toHaveBeenLastCalledWith('the outcome');
    sayRfqOutcome(t, 'the outcome', undefined);
    expect(said).toHaveBeenLastCalledWith('the outcome', ar(`${P}.outcomes.gone`));
    for (const outcome of ['issued', 'biddingClosed', 'cancelled']) {
      expect(SOURCE).toContain(`sayRfqOutcome(t, t(\`\${P}.outcomes.${outcome}\`), answered);`);
    }
  });
});
