// What the dialogs of a document's acts share (P2.W1, one home since P3.W1): the alert's words, a
// moved version in the document's own, the wait for the re-read that a moved version asks for, what
// that re-read came to, and an act the re-read record no longer lists enabled, whose dialog has
// nothing left to send — for a purchase request and for an RFQ, by one rule.
import { describe, expect, it } from 'vitest';
import { act, purchaseRequestDetail } from '../purchase-request-fixtures';
import { rfqDetail } from '../rfq-fixtures';
import { ApiError } from '../../../shared/lib/api-client';
import { actGoneAfterRefusal, alertOf, awaitsReread, rereadFailed } from './act-dialogs';

const V = 'administrationPurchaseRequest.view';
const A = 'administrationPurchaseRequest.approve';
const X = 'administrationPurchaseRequest.cancel';

describe('an act’s dialog after a refusal', () => {
  const refused = new Error('refused');
  const withActs = (...acts: ReturnType<typeof act>[]) =>
    purchaseRequestDetail({ availableActions: acts });

  it('has nothing left to send once the re-read record no longer lists its act, or lists it disabled', () => {
    // A lost race: the request was cancelled meanwhile, so decide and return are gone.
    expect(actGoneAfterRefusal(true, refused, withActs(), 'decide')).toBe(true);
    expect(actGoneAfterRefusal(true, refused, withActs(act('cancel', X)), 'return')).toBe(true);
    expect(
      actGoneAfterRefusal(true, refused, withActs(act('withdraw', V, 'decided')), 'withdraw'),
    ).toBe(true);
  });

  it('stays open while the act is still listed enabled, before any refusal, and once closed', () => {
    // The re-read has not landed yet, or the request still takes the act (another step's turn).
    expect(actGoneAfterRefusal(true, refused, withActs(act('decide', A)), 'decide')).toBe(false);
    // Nothing refused: a signal underneath leaves an untouched dialog to its own press.
    expect(actGoneAfterRefusal(true, null, withActs(), 'decide')).toBe(false);
    expect(actGoneAfterRefusal(false, refused, withActs(), 'decide')).toBe(false);
  });
});

describe('the same rule on an RFQ (P3.W1)', () => {
  it('closes an issue’s dialog once another reader issued it, and keeps it while the act stands', () => {
    const refused = new Error('refused');
    const issued = rfqDetail({ availableActions: [act('cancel', 'administrationRfq.edit')] });
    expect(actGoneAfterRefusal(true, refused, issued, 'issue')).toBe(true);
    expect(actGoneAfterRefusal(true, refused, issued, 'cancel')).toBe(false);
  });
});

describe('the alert of a refused press', () => {
  const say = () => 'the refusal’s own words';

  it('says nothing before a refusal, and a moved version in the document’s own words', () => {
    expect(alertOf(null, 'moved', say)).toBeNull();
    expect(alertOf(new ApiError('STALE_DOCUMENT', 'x', 409), 'moved', say)).toBe('moved');
    expect(alertOf(new ApiError('FORBIDDEN', 'x', 403), 'moved', say)).toBe(say());
  });
});

describe('the wait for a re-read', () => {
  const moved = new ApiError('STALE_DOCUMENT', 'x', 409);
  const pressedOn = { version: 3 };

  it('lasts while the record is being read and still shows the version that was refused', () => {
    expect(awaitsReread(moved, pressedOn, { version: 3 }, true)).toBe(true);
    // It answered, or came to nothing: the dialog says which, and its confirm may be pressed.
    expect(awaitsReread(moved, pressedOn, { version: 4 }, true)).toBe(false);
    expect(awaitsReread(moved, pressedOn, { version: 3 }, false)).toBe(false);
  });

  it('is for a moved version alone, and for no press that was not refused', () => {
    const blocked = new ApiError('ADMINISTRATION_TRANSITION_BLOCKED', 'x', 422);
    expect(awaitsReread(blocked, pressedOn, { version: 3 }, true)).toBe(false);
    expect(awaitsReread(undefined, undefined, { version: 3 }, true)).toBe(false);
    // Unless the dialog says of the page what another refusal means too.
    expect(awaitsReread(blocked, pressedOn, { version: 3 }, true, () => true)).toBe(true);
  });

  it('came to nothing only while the page still shows the version that was refused', () => {
    expect(rereadFailed(true, pressedOn, { version: 3 })).toBe(true);
    expect(rereadFailed(false, pressedOn, { version: 3 })).toBe(false);
    // The re-read answered, and a later read failed: the page still shows the newer version.
    expect(rereadFailed(true, pressedOn, { version: 4 })).toBe(false);
  });
});
