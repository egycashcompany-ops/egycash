// How the forms read the module's refusals: a name taken, a record saved elsewhere, and which branches
// or area a refused save of areas names.
import { describe, expect, it } from 'vitest';
import { ErrorCodes, type ApiErrorDetail } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import {
  agreementRefusal,
  areaRefusal,
  dayRefusal,
  hasMoved,
  isStale,
  nameTaken,
  retiredChoices,
} from './refusals';

const refusal = (code: string, details?: ApiErrorDetail[]): ApiError =>
  new ApiError(code, 'refused', 409, details);
const naming = (field: string, ...ids: string[]): ApiErrorDetail[] =>
  ids.map((message) => ({ field, code: 'x', message }));

describe('the module’s refusals', () => {
  it('puts a taken name beside its box, and no other duplicate there', () => {
    expect(nameTaken(refusal(ErrorCodes.MARKETING_DUPLICATE, naming('name', 'x')))).toBe(true);
    expect(nameTaken(refusal(ErrorCodes.MARKETING_DUPLICATE, naming('code', 'x')))).toBe(false);
    expect(nameTaken(refusal(ErrorCodes.MARKETING_LINK_TAKEN, naming('name', 'x')))).toBe(false);
    expect(nameTaken(new Error('offline'))).toBe(false);
  });

  it('knows a record saved elsewhere', () => {
    expect(isStale(refusal(ErrorCodes.STALE_DOCUMENT))).toBe(true);
    expect(isStale(new Error('offline'))).toBe(false);
  });

  it('puts a retired choice and a day that does not fit beside their boxes', () => {
    expect(
      retiredChoices(refusal(ErrorCodes.MARKETING_RETIRED_REFERENCE, naming('serviceId', 's1'))),
    ).toEqual(['serviceId']);
    expect(retiredChoices(refusal(ErrorCodes.MARKETING_DUPLICATE, naming('name', 'x')))).toEqual(
      [],
    );
    const days = [{ field: 'endsOn', code: 'beforeStart', message: '' }];
    expect(dayRefusal(refusal(ErrorCodes.MARKETING_DATES_INVALID, days))).toEqual({
      field: 'endsOn',
      problem: 'beforeStart',
    });
    expect(dayRefusal(refusal(ErrorCodes.STALE_DOCUMENT, days))).toBeNull();
  });

  it('says why a document may not be sent, decided or registered, where the details tell', () => {
    const why = (code: string, detail: string) =>
      agreementRefusal(refusal(code, [{ field: 'f', code: detail, message: 'CT-2027-00002' }]));
    expect(why(ErrorCodes.MARKETING_APPROVAL_CHAIN_MISSING, 'emptyStep')).toEqual({
      key: 'marketing.agreements.refusals.chain.emptyStep',
    });
    expect(why(ErrorCodes.MARKETING_APPROVAL_REFUSED, 'ownSubmission')).toEqual({
      key: 'marketing.agreements.refusals.decision.ownSubmission',
    });
    expect(why(ErrorCodes.MARKETING_REGISTRATION_CLOSED, 'closed')).toEqual({
      key: 'marketing.agreements.refusals.registration.closed',
    });
    expect(why(ErrorCodes.MARKETING_PERIOD_TAKEN, 'x')).toEqual({
      key: 'marketing.agreements.refusals.periodTaken',
      params: { contract: 'CT-2027-00002' },
    });
    expect(why(ErrorCodes.MARKETING_PRICE_TABLE_INVALID, 'rowEmpty')).toEqual({
      key: 'marketing.agreements.refusals.pricesIncomplete',
    });
    // Its own page lists what is missing, and has no table to open.
    expect(
      agreementRefusal(
        refusal(ErrorCodes.MARKETING_PRICE_TABLE_INVALID, naming('rows', 'x')),
        true,
      ),
    ).toEqual({
      key: 'marketing.agreements.refusals.pricesIncompleteHere',
    });
    expect(why(ErrorCodes.STALE_DOCUMENT, 'x')).toBeNull();
    expect(agreementRefusal(refusal(ErrorCodes.MARKETING_APPROVAL_CHAIN_MISSING))).toBeNull();
  });

  it('tells a record that moved, saved since or sent for approval, from any other refusal', () => {
    expect(
      [
        ErrorCodes.STALE_DOCUMENT,
        ErrorCodes.MARKETING_INVALID_TRANSITION,
        ErrorCodes.FORBIDDEN,
      ].map((code) => hasMoved(refusal(code))),
    ).toEqual([true, true, false]);
    expect(hasMoved(new Error('offline'))).toBe(false);
  });

  it('says which branches moved or are gone, and which area was retired', () => {
    expect(areaRefusal(refusal(ErrorCodes.STALE_DOCUMENT, naming('branchId', 'b1', 'b2')))).toEqual(
      {
        why: 'moved',
        ids: ['b1', 'b2'],
      },
    );
    expect(
      areaRefusal(refusal(ErrorCodes.MARKETING_SOURCE_ROW_UNKNOWN, naming('branchId', 'b3'))),
    ).toEqual({ why: 'gone', ids: ['b3'] });
    expect(
      areaRefusal(refusal(ErrorCodes.MARKETING_RETIRED_REFERENCE, naming('areaId', 'a1'))),
    ).toEqual({ why: 'retired', ids: ['a1'] });
  });

  it('names nothing when the refusal does not, so the page says the refusal itself', () => {
    expect(areaRefusal(refusal(ErrorCodes.STALE_DOCUMENT))).toBeNull();
    expect(areaRefusal(refusal(ErrorCodes.FORBIDDEN, naming('branchId', 'b1')))).toBeNull();
    expect(areaRefusal(new Error('offline'))).toBeNull();
  });
});
