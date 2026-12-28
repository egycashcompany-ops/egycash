// The annex form's state: a renewal opens filled in from its contract, its days are checked beside the
// contract's, and an edit sends only what changed.
import { describe, expect, it } from 'vitest';
import { CreateMarketingAnnexSchema } from '@ecms/contracts';
import { annexDetail, contractDetail } from '../screen-fixtures';
import {
  annexChanges,
  annexCreateBody,
  annexDates,
  annexFormFrom,
  increaseWrong,
  newAnnexForm,
} from './annex-form';

const CONTRACT = contractDetail({ status: 'active' });
const TODAY = '2027-06-01';

describe('a new annex', () => {
  it('of renewal starts the day after the end, for one more term, at the contract’s own increase', () => {
    expect(newAnnexForm(CONTRACT, 'renewal', true, TODAY)).toMatchObject({
      effectiveFrom: '2028-01-01',
      newEndsOn: '2028-12-31',
      changesPrices: true,
      increase: '7.5',
    });
  });

  it('of renewal starts after the term that runs today, when the contract has renewed itself since', () => {
    expect(newAnnexForm(CONTRACT, 'renewal', true, '2029-06-01')).toMatchObject({
      effectiveFrom: '2030-01-01',
      newEndsOn: '2030-12-31',
    });
  });

  it('changes no prices for whoever may not write them', () => {
    expect(newAnnexForm(CONTRACT, 'renewal', false, TODAY)).toMatchObject({
      changesPrices: false,
      increase: '',
    });
    expect(newAnnexForm(CONTRACT, 'correction', false, TODAY).changesPrices).toBe(false);
    expect(newAnnexForm(CONTRACT, 'correction', true, TODAY).changesPrices).toBe(true);
    expect(newAnnexForm(CONTRACT, 'amendment', true, TODAY)).toMatchObject({
      effectiveFrom: '',
      changesPrices: false,
    });
  });

  it('says what its days break, and nothing before a first day is typed', () => {
    const renewal = newAnnexForm(CONTRACT, 'renewal', true, TODAY);
    expect(annexDates(renewal, CONTRACT)).toBeNull();
    expect(annexDates({ ...renewal, effectiveFrom: '' }, CONTRACT)).toBeNull();
    expect(annexDates({ ...renewal, newEndsOn: '' }, CONTRACT)).toEqual({
      field: 'newEndsOn',
      problem: 'required',
    });
    expect(annexDates({ ...renewal, effectiveFrom: '2026-01-01' }, CONTRACT)).toEqual({
      field: 'effectiveFrom',
      problem: 'beforeContract',
    });
  });

  it('sends a body the contract takes, and a raise only with prices', () => {
    const form = {
      ...newAnnexForm(CONTRACT, 'renewal', true, TODAY),
      subject: ' تجديد ',
      notes: 'س',
    };
    const body = annexCreateBody(form, true);
    expect(CreateMarketingAnnexSchema.safeParse(body).success).toBe(true);
    expect(body).toMatchObject({ subject: 'تجديد', notes: 'س', increaseBasisPoints: 750 });
    expect(annexCreateBody({ ...form, changesPrices: false }, false)).toMatchObject({
      notes: null,
      increaseBasisPoints: null,
    });
    expect(increaseWrong({ increase: '7,5' })).toBe(true);
    expect(increaseWrong({ increase: '' })).toBe(false);
  });
});

describe('an edit', () => {
  it('sends only what changed, and no note its reader was not shown', () => {
    const annex = annexDetail();
    const form = annexFormFrom(annex);
    expect(annexChanges(form, annex)).toEqual({});
    expect(annexChanges({ ...form, newEndsOn: '', notes: 'س' }, annex)).toEqual({
      newEndsOn: null,
      notes: 'س',
    });
    const withheld = annexDetail({ pricesShown: false });
    expect(annexChanges({ ...form, notes: 'س' }, withheld)).toEqual({});
  });
});
