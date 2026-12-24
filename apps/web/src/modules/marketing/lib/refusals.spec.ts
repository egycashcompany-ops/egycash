// How the forms read the module's refusals: a name taken, a record saved elsewhere, and which branches
// or area a refused save of areas names.
import { describe, expect, it } from 'vitest';
import { ErrorCodes, type ApiErrorDetail } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { areaRefusal, isStale, nameTaken } from './refusals';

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
