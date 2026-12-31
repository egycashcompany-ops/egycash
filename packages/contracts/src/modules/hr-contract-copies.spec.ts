// How many copies of each hiring paper a print gives, and the number asked for instead.
import { describe, expect, it } from 'vitest';
import {
  HiringPackRequestSchema,
  INSURANCE_FORM_ONE_KEY,
  PAPER_COPIES_MAX,
  RenderCandidateBulkSchema,
  RenderCandidatePapersSchema,
  RenderEmployeeBulkSchema,
  copiesFor,
  paperCopies,
} from './hr-contract.js';

const CONTRACT = { key: 'egycash.hiring.contract', kind: 'contract' } as const;
const FORM_ONE = { key: INSURANCE_FORM_ONE_KEY, kind: 'form' } as const;
const RECEIPT = { key: 'egycash.hiring.work-receipt', kind: 'form' } as const;

describe('the copies of a paper', () => {
  // «العقد بيطبع 4 نسخ … نموذج رقم 1 بيطبع نسختين … الباقي كدا كدا ورقه واحده».
  it('are four of the contract, two of form 1, one of the rest', () => {
    expect([CONTRACT, FORM_ONE, RECEIPT].map(paperCopies)).toEqual([4, 2, 1]);
  });

  it('are the number asked for, where one was', () => {
    const asked = [
      { key: CONTRACT.key, copies: 2 },
      { key: CONTRACT.key, copies: 3 },
    ];
    expect(copiesFor(CONTRACT, asked)).toBe(3);
    expect(copiesFor(FORM_ONE, asked)).toBe(2);
    expect(copiesFor(CONTRACT)).toBe(4);
  });

  it('are asked for by every print, a whole number from one to ten', () => {
    const id = '64b1f0cccccccccccccccc0f';
    const keys = [CONTRACT.key];
    const requests = (copies: number) => {
      const asked = [{ key: CONTRACT.key, copies }];
      return [
        HiringPackRequestSchema.safeParse({ employeeId: id, copies: asked }),
        RenderCandidatePapersSchema.safeParse({ keys, print: true, copies: asked }),
        RenderCandidateBulkSchema.safeParse({ people: [{ offerId: id, keys, copies: asked }] }),
        RenderEmployeeBulkSchema.safeParse({ people: [{ employeeId: id, keys, copies: asked }] }),
      ].map((result) => result.success);
    };
    for (const copies of [1, 4, PAPER_COPIES_MAX])
      expect(requests(copies), String(copies)).toEqual([true, true, true, true]);
    for (const copies of [0, 1.5, -1, PAPER_COPIES_MAX + 1])
      expect(requests(copies), String(copies)).toEqual([false, false, false, false]);
  });
});
