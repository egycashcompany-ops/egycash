// The contract form's state: what is required, the end worked out from the term, the days and the numbers
// that do not fit, the body a create sends as the contract reads it, and that an edit sends only what
// changed — with no text a reader without prices was not shown.
import { describe, expect, it } from 'vitest';
import { CreateMarketingContractSchema, UpdateMarketingContractSchema } from '@ecms/contracts';
import { contractDetail, contractRow, oid } from '../screen-fixtures';
import {
  EMPTY_SIGNATORY,
  contractChanges,
  contractCreateBody,
  contractDates,
  contractFormFrom,
  contractNumberProblems,
  contractRequired,
  isFilled,
  workedOutEnd,
  type ContractForm,
  type FilledContractForm,
} from './contract-form';

const filled = (over: Partial<ContractForm> = {}): FilledContractForm => {
  const form: ContractForm = {
    ...contractFormFrom(null),
    client: contractRow().client,
    serviceIds: [oid(1)],
    title: ' عقد جديد ',
    startsOn: '2027-01-01',
    termMonths: '12',
    renewalMode: 'automatic',
    ...over,
  };
  if (!isFilled(form)) throw new Error('not filled');
  return form;
};

describe('a new contract', () => {
  it('asks for its client, services, title, start and renewal, and a name beside a role', () => {
    const blank = { ...contractFormFrom(null), clientSignatories: [EMPTY_SIGNATORY] };
    expect(contractRequired(blank)).toEqual({
      client: false,
      services: false,
      title: false,
      startsOn: false,
      renewalMode: false,
      ourSignatory: true,
      clientSignatories: [false],
    });
    expect(
      contractRequired({ ...blank, ourSignatory: { name: ' ', role: 'مدير' } }).ourSignatory,
    ).toBe(false);
    expect(Object.values(contractRequired(filled())).flat()).not.toContain(false);
  });

  it('works out its end from the term, until one is typed', () => {
    expect(workedOutEnd(filled())).toBe('2027-12-31');
    expect(workedOutEnd(filled({ termMonths: '' }))).toBeNull();
    expect(contractDates(filled())).toBeNull();
    expect(contractDates(filled({ termMonths: '', renewalMode: 'none' }))).toEqual({
      field: 'endsOn',
      problem: 'required',
    });
    expect(contractDates(filled({ endsOn: '2026-06-30' }))).toEqual({
      field: 'endsOn',
      problem: 'beforeStart',
    });
  });

  it('refuses a number its box does not take, and says which', () => {
    expect(
      contractNumberProblems(
        filled({ termMonths: '0', noticeDays: '1.5', increase: '7.555', vat: '101' }),
      ),
    ).toEqual({ termMonths: true, noticeDays: true, increase: true, vat: true });
    expect(contractNumberProblems(filled({ noticeDays: '0', increase: '7.5', vat: '14' }))).toEqual(
      { termMonths: false, noticeDays: false, increase: false, vat: false },
    );
  });

  it('sends a body the contract takes, percentages in hundredths of a percent', () => {
    const body = contractCreateBody(
      filled({ increase: '7.5', vat: '14', paymentTerms: ' السداد شهري ' }),
      true,
    );
    expect(CreateMarketingContractSchema.safeParse(body).success).toBe(true);
    expect(body).toMatchObject({
      title: 'عقد جديد',
      endsOn: null,
      termMonths: 12,
      vatBasisPoints: 1400,
      paymentTerms: 'السداد شهري',
      renewal: { mode: 'automatic', noticeDays: null, increaseBasisPoints: 750 },
    });
  });

  it('sends none of the texts that may state an amount for a reader without prices', () => {
    expect(
      contractCreateBody(
        filled({ paymentTerms: 'س', penalties: 'س', notes: 'س', renewalNote: 'س' }),
        false,
      ),
    ).toMatchObject({ paymentTerms: null, penalties: null, notes: null, renewal: { note: null } });
  });
});

describe('an edit', () => {
  const contract = contractDetail();
  const edited = (over: Partial<ContractForm>) =>
    contractChanges({ ...contractFormFrom(contract), ...over } as FilledContractForm, contract);

  it('sends nothing when nothing changed, and one field when one did', () => {
    expect(edited({})).toEqual({});
    expect(edited({ title: 'عنوان آخر' })).toEqual({ title: 'عنوان آخر' });
    expect(
      UpdateMarketingContractSchema.safeParse({ ...edited({ notes: 'ملاحظة' }), version: 3 })
        .success,
    ).toBe(true);
  });

  it('works the end out again when the term changes, and keeps one typed over it', () => {
    expect(contractFormFrom(contract).endsOn).toBe('');
    expect(edited({ termMonths: '24' })).toEqual({ termMonths: 24, endsOn: null });
    const typed = contractDetail({ endsOn: '2027-11-30' });
    expect(contractFormFrom(typed).endsOn).toBe('2027-11-30');
  });
});
