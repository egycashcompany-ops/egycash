// An RFQ's act dialogs, proven against what they render (P3 plan §9.4): the issue saying to how many
// it goes, the bidding's close, and the cancel, whose reason is asked by the status; each confirm in
// the act's own words; a refusal said whole in the reader's words, a retired supplier by name; and a
// 204 said as the outcome with what it means under it.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorCodes, type AdministrationRfqDetailDto } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { toast } from '../../../shared/ui/toast/toast-store';
import { ar, renderScreen, text } from '../screen-fixtures';
import { rfqDetail, rfqDraft } from '../rfq-fixtures';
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

describe('a refused press', () => {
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
