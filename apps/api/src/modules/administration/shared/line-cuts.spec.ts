// The rules of a request's lines, over a counter that is not the purchase request's (P6.0): what a
// material request's issues serve. The purchase request's own specs hold every rule over `orderedQty`;
// this one holds that nothing in the shared file knows that name.
import { ErrorCodes } from '@ecms/contracts';
import { describe, expect, it } from 'vitest';
import {
  cutsRefusal,
  foldCuts,
  leftOf,
  linesAfterCuts,
  nothingLeft,
  openQty,
  progressOf,
  remainderOf,
  remainderRefusal,
  type RemainderRules,
} from './line-cuts';

interface IssuedLine {
  _id: string;
  itemCode: string;
  qty: number;
  cancelledQty: number;
  issuedQty: number;
}

const A = '65f0000000000000000000a1';
const B = '65f0000000000000000000b2';
const line = (over: Partial<IssuedLine> = {}): IssuedLine => ({
  _id: A,
  itemCode: 'ITM-1',
  qty: 10,
  cancelledQty: 0,
  issuedQty: 0,
  ...over,
});
const issued = (of: IssuedLine): number => of.issuedQty;

describe('what is left of a line, and how far a request has come', () => {
  it('reads the counter it is given', () => {
    const one = line({ cancelledQty: 2, issuedQty: 3 });
    expect([openQty(one), leftOf(one, issued)]).toEqual([8, 5]);
  });

  it('nothing, some, all: a line cancelled in full is served', () => {
    expect(progressOf([line(), line({ _id: B })], issued)).toBe('none');
    expect(progressOf([line({ issuedQty: 10 }), line({ _id: B })], issued)).toBe('some');
    const done = [line({ issuedQty: 10 }), line({ _id: B, cancelledQty: 10 })];
    expect([progressOf(done, issued), nothingLeft(done, issued)]).toEqual(['all', true]);
  });
});

describe('an approver’s cuts', () => {
  it('lower a line, and never past what it still asks for', () => {
    const lines = [line({ cancelledQty: 4 }), line({ _id: B })];
    expect(cutsRefusal(lines, [{ lineId: A, qty: 6 }])).toBeNull();
    expect(cutsRefusal(lines, [{ lineId: A, qty: 7 }])?.details).toMatchObject([
      { field: 'cuts.0.qty', code: 'cutTooLarge' },
    ]);
    expect(linesAfterCuts(lines, [{ lineId: A.toUpperCase(), qty: 6 }])[0]?.cancelledQty).toBe(10);
  });

  it('a return folds them, and keeps the counter of the line as it was', () => {
    const { lines, folded } = foldCuts([
      line({ cancelledQty: 4 }),
      line({ _id: B, cancelledQty: 10 }),
    ]);
    expect(lines).toEqual([line({ qty: 6 })]);
    expect(folded.map(({ from, to }) => [from, to])).toEqual([
      [10, 6],
      [10, 0],
    ]);
  });
});

describe('the cancel of what is left', () => {
  const rules: RemainderRules<IssuedLine, 'nothingIssued'> = {
    servedOf: issued,
    nothingServed: 'nothingIssued',
    message: 'what is left is cancelled',
  };
  const told = (lines: IssuedLine[], sent?: { lineId: string; qty: number }[]) => {
    const refusal = remainderRefusal(lines, sent, rules);
    return refusal === null
      ? null
      : [
          `${String(refusal.httpStatus)} ${refusal.code}`,
          ...(refusal.details ?? []).map(({ field, code }) => `${field ?? ''} · ${code}`),
        ];
  };
  const blocked = `422 ${ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED}`;

  it('takes every line’s whole rest when none is named', () => {
    const lines = [line({ issuedQty: 4 }), line({ _id: B, issuedQty: 10 })];
    expect(remainderOf(lines, undefined, issued)).toEqual([{ lineId: A, qty: 6 }]);
    expect(told(lines)).toBeNull();
  });

  it('says in the document’s own word that nothing was served, and that nothing is left', () => {
    expect(told([line()])).toEqual([blocked, 'lines · nothingIssued']);
    expect(told([line({ issuedQty: 10 })])).toEqual([blocked, 'lines · nothingOpen']);
  });

  it('names every line that fails, and needs nothing else to hold one', () => {
    const lines = [line({ issuedQty: 4 }), line({ _id: B })];
    expect(
      told(lines, [
        { lineId: A, qty: 7 },
        { lineId: A, qty: 1 },
        { lineId: '65f0000000000000000000ff', qty: 1 },
      ]),
    ).toEqual([
      blocked,
      'lines.0.qty · qtyTooLarge',
      'lines.1.lineId · duplicateLine',
      'lines.2.lineId · unknownLine',
    ]);
  });
});
