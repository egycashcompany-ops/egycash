// How the RFQ screens read a request for quotation (P3 plan §7, §9.4): a pill for every status, the
// word of an RFQ with no number, the acts drawn — the server's, of those these screens can run —
// when a cancel asks its reason, what holds a create back, and when an open record reads itself
// again for a response time that no signal announces.
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_MAX_DOCUMENT_LINES,
  ADMINISTRATION_RFQ_MAX_SOURCES,
  ADMINISTRATION_RFQ_STATUSES,
  type AdministrationAvailableActionDto,
} from '@ecms/contracts';
import { act } from '../purchase-request-fixtures';
import { rfqDetail, rfqDraft } from '../rfq-fixtures';
import {
  RFQ_STATUS_TONE,
  branchHoldsBackCreate,
  dueCameUnread,
  dueRecheckDelay,
  rfqActs,
  rfqNeedsReason,
  rfqUnnumberedKey,
  tooManySources,
} from './rfq-view';

const CREATE = 'administrationRfq.create';
const EDIT = 'administrationRfq.edit';

describe('words and tones', () => {
  it('gives every status its pill, green for an award alone', () => {
    expect(Object.keys(RFQ_STATUS_TONE).sort()).toEqual([...ADMINISTRATION_RFQ_STATUSES].sort());
    expect(
      ADMINISTRATION_RFQ_STATUSES.filter((status) => RFQ_STATUS_TONE[status] === 'success'),
    ).toEqual(['awarded']);
    // What waits for prices and what is being compared are told apart.
    expect(RFQ_STATUS_TONE.issued).not.toBe(RFQ_STATUS_TONE.evaluating);
  });

  it('calls an RFQ with no number a draft while it is one, and numberless once cancelled as one', () => {
    expect(rfqUnnumberedKey('draft')).toBe('administration.rfqs.unnumbered');
    expect(rfqUnnumberedKey('cancelled')).toBe('administration.rfqs.noNumber');
  });

  it('asks a cancel’s reason from the issue on, by the status alone', () => {
    expect(ADMINISTRATION_RFQ_STATUSES.filter(rfqNeedsReason)).toEqual(['issued', 'evaluating']);
  });
});

describe('the record’s acts, from the server’s list alone', () => {
  it('draws what is listed, in its own order, each with its reason', () => {
    const acts = rfqActs(
      rfqDraft({
        availableActions: [act('cancel', EDIT), act('issue', CREATE), act('edit', EDIT)],
      }),
    );
    expect(acts.map((one) => one.key)).toEqual(['edit', 'issue', 'cancel']);
    const [close] = rfqActs(
      rfqDetail({ availableActions: [act('closeBidding', EDIT, 'beforeDue')] }),
    );
    expect(close).toMatchObject({ enabled: false, reason: 'beforeDue' });
    expect(rfqActs(rfqDetail({ availableActions: [] }))).toEqual([]);
  });

  it('draws no button for an act these screens have no way to run', () => {
    // The API lists a quotation's acts before a screen can run them.
    const listed = [
      act('recordQuotation', EDIT) as unknown as AdministrationAvailableActionDto,
      act('closeBidding', EDIT),
    ];
    expect(rfqActs(rfqDetail({ availableActions: listed })).map((one) => one.key)).toEqual([
      'closeBidding',
    ]);
  });
});

describe('what holds a create back', () => {
  it('is another branch than the account’s own, chosen in the top bar', () => {
    expect(branchHoldsBackCreate('b-2', 'b-1')).toBe(true);
    expect(branchHoldsBackCreate('b-1', 'b-1')).toBe(false);
    expect(branchHoldsBackCreate(null, 'b-1')).toBe(false);
    // An account with no home branch: the server answers it.
    expect(branchHoldsBackCreate('b-2', null)).toBe(false);
  });

  it('is more lines than one RFQ takes', () => {
    expect(tooManySources(ADMINISTRATION_RFQ_MAX_SOURCES)).toBe(false);
    expect(tooManySources(ADMINISTRATION_RFQ_MAX_SOURCES + 1)).toBe(true);
    // Every line has a source, so this one bound also keeps the lines within a document's.
    expect(ADMINISTRATION_RFQ_MAX_SOURCES).toBeLessThanOrEqual(ADMINISTRATION_MAX_DOCUMENT_LINES);
  });
});

describe('an open record and the response time', () => {
  const DUE = Date.parse('2026-12-20T10:00:00.000Z');
  const MINUTE = 60_000;
  const waiting = rfqDetail({ availableActions: [act('closeBidding', EDIT, 'beforeDue')] });

  it('waits for it, and asks no more often than each minute nor less than each hour', () => {
    expect(dueRecheckDelay(waiting, DUE - 10 * MINUTE)).toBe(10 * MINUTE);
    expect(dueRecheckDelay(waiting, DUE - 48 * 60 * MINUTE)).toBe(60 * MINUTE);
    expect(dueRecheckDelay(waiting, DUE - 1000)).toBe(MINUTE);
    // The reader's clock runs ahead: the act is still held back, so it is asked again, not at once.
    expect(dueRecheckDelay(waiting, DUE + 5 * MINUTE)).toBe(MINUTE);
  });

  it('asks nothing once the act is enabled, held back by something else, or gone', () => {
    const now = DUE - 10 * MINUTE;
    for (const rfq of [
      undefined,
      rfqDetail({ availableActions: [act('closeBidding', EDIT)] }),
      rfqDetail({ availableActions: [act('closeBidding', EDIT, 'outOfReach')] }),
      rfqDetail({ availableActions: [act('cancel', EDIT)] }),
      rfqDetail({
        availableActions: [act('closeBidding', EDIT, 'beforeDue')],
        responseDueAt: null,
      }),
    ]) {
      expect(dueRecheckDelay(rfq, now)).toBe(false);
      expect(dueCameUnread(rfq, DUE + MINUTE)).toBe(false);
    }
  });

  it('knows that it came while the tab was hidden', () => {
    expect(dueCameUnread(waiting, DUE - 1)).toBe(false);
    expect(dueCameUnread(waiting, DUE)).toBe(true);
  });
});
