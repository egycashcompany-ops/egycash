// The three rules that make the import safe to run on a register that is NOT empty: a blank never
// overwrites a value, a value never overwrites a different value, and everything else is filled.
import { describe, expect, it } from 'vitest';
import {
  planPracticeRow,
  planWeaponRow,
  type ExistingPracticeLicence,
  type ExistingWeaponLicence,
} from './plan';
import { readRow } from './reading';

const weapon = (over: Partial<ExistingWeaponLicence> = {}): ExistingWeaponLicence => ({
  id: '65b000000000000000000001',
  ownership: 'company',
  licenseNumber: null,
  issuedAt: null,
  expiresAt: null,
  kind: null,
  militaryExemption: null,
  notes: null,
  version: 3,
  ...over,
});

const practice = (over: Partial<ExistingPracticeLicence> = {}): ExistingPracticeLicence => ({
  id: '65b000000000000000000002',
  status: 'notStarted',
  licenceNumber: null,
  issuedAt: null,
  expiresAt: null,
  kind: null,
  notes: null,
  version: 0,
  ...over,
});

const sheet = { note: 'مؤمنة', licenceNumber: '493/2', issued: '11/2/2024', expiry: '31/12/2029' };

describe('planWeaponRow', () => {
  it('fills the backfill’s row rather than adding a second one beside it', () => {
    // What 256 of the live rows look like: an ownership and an expiry, and nothing else. A second
    // row for the same holder would leave the register unable to answer «فين رخصة فلان؟».
    const plan = planWeaponRow(readRow(sheet), [weapon({ expiresAt: '2029-12-31' })]);
    expect(plan.kind).toBe('fill');
    expect(plan.kind === 'fill' && plan.set).toEqual({
      licenseNumber: '493/2',
      issuedAt: '2024-02-11',
      kind: 'secured',
    });
    // The expiry already agreed, so it is not written again.
    expect(plan.conflicts).toHaveLength(0);
  });

  it('creates a row for a holder the register does not have one for', () => {
    const plan = planWeaponRow(readRow(sheet), []);
    expect(plan.kind === 'create' && plan.set).toMatchObject({
      ownership: 'company',
      licenseNumber: '493/2',
      kind: 'secured',
      militaryExemption: null,
    });
  });

  it('keeps a stored value where the sheet’s cell is blank', () => {
    // The sheet is one day's paperwork, not a deletion order.
    const plan = planWeaponRow(readRow({ note: 'مؤمنة' }), [
      weapon({ expiresAt: '2029-12-31', licenseNumber: '493/2' }),
    ]);
    expect(plan.kind === 'fill' && plan.set).toEqual({ kind: 'secured' });
  });

  it('writes nothing and REPORTS where the two disagree', () => {
    // The backfill's expiry against the sheet's. One of them is out of date and this cannot know
    // which; a person can.
    const plan = planWeaponRow(readRow(sheet), [weapon({ expiresAt: '2026-01-01' })]);
    expect(plan.conflicts).toEqual([
      { field: 'expiresAt', stored: '2026-01-01', sheet: '2029-12-31' },
    ]);
    expect(plan.kind === 'fill' && plan.set.expiresAt).toBeUndefined();
  });

  it('does nothing at all on a second run', () => {
    // Idempotence, which is what makes the import safe to repeat when new sheets arrive.
    const first = planWeaponRow(readRow(sheet), [weapon()]);
    expect(first.kind).toBe('fill');
    const filled = weapon({
      licenseNumber: '493/2',
      issuedAt: '2024-02-11',
      expiresAt: '2029-12-31',
      kind: 'secured',
    });
    const second = planWeaponRow(readRow(sheet), [filled]);
    expect(second.kind).toBe('nothing');
  });

  it('files an exemption against the holder’s OWN licence, not the company’s', () => {
    // «إعفاء ق . م» is a personal-half fact, so a holder who has a company row gets a personal one
    // opened rather than the exemption forced onto the wrong half.
    const plan = planWeaponRow(readRow({ expiry: 'إعفاء ق . م', issued: '1/1/2022' }), [weapon()]);
    expect(plan.kind === 'create' && plan.set).toMatchObject({
      ownership: 'personal',
      militaryExemption: true,
      issuedAt: '2022-01-01',
      expiresAt: null,
      kind: null,
    });
  });

  it('fills the holder’s own row when they already have one', () => {
    const plan = planWeaponRow(readRow({ expiry: 'إعفاء ق . م' }), [
      weapon({ ownership: 'personal', id: '65b00000000000000000000a' }),
    ]);
    expect(plan.kind === 'fill' && plan.id).toBe('65b00000000000000000000a');
    expect(plan.kind === 'fill' && plan.set).toEqual({ militaryExemption: true });
  });
});

describe('planPracticeRow', () => {
  it('fills the empty cycle the register already opened', () => {
    // 103 live rows are `notStarted` and hold nothing. This is the cycle a row is about.
    const plan = planPracticeRow(readRow({ ...sheet, licenceNumber: '605/1' }), [practice()]);
    expect(plan.kind).toBe('fill');
    expect(plan.kind === 'fill' && plan.set).toEqual({
      licenceNumber: '605/1',
      issuedAt: '2024-02-11',
      expiresAt: '2029-12-31',
      kind: 'secured',
      // The row names a licence with a number and a day of issue, so the cycle it fills is one that
      // has reached the end of its chain — see the owner's «ب» (2026-12-29).
      status: 'issued',
    });
  });

  describe('the stage, for a licence that already exists on paper', () => {
    it('marks the cycle «صادرة» when the row carries a number AND a day of issue', () => {
      const plan = planPracticeRow(readRow({ ...sheet, licenceNumber: '605/1' }), [practice()]);
      expect(plan.kind === 'fill' && plan.set['status']).toBe('issued');
    });

    it('leaves the stage alone for a number with no day of issue', () => {
      // A number with no date is a packet somebody has started filing, not a licence.
      const plan = planPracticeRow(readRow({ ...sheet, licenceNumber: '605/1', issued: null }), [
        practice(),
      ]);
      expect(plan.kind === 'fill' && plan.set['status']).toBeUndefined();
    });

    it('leaves the stage alone for a day of issue with no number', () => {
      // A date with no number is a cell nobody finished.
      const plan = planPracticeRow(readRow({ ...sheet, licenceNumber: null }), [practice()]);
      expect(plan.kind === 'fill' && plan.set['status']).toBeUndefined();
    });

    it('opens a NEW cycle already «صادرة» rather than at the start of the chain', () => {
      // Every cycle the holder has is finished, so a row about an issued licence opens one that
      // says so — opening it at «لم يبدأ» would show a licence in his hand as paperwork nobody has
      // begun.
      const plan = planPracticeRow(readRow({ ...sheet, licenceNumber: '605/1' }), [
        practice({ status: 'rejected' }),
      ]);
      expect(plan.kind).toBe('create');
      expect(plan.kind === 'create' && plan.set['status']).toBe('issued');
    });

    it('moves a cycle part-way along the chain, forwards', () => {
      // «تحت الفحص الجنائي» is still open, and a sheet naming the issued licence is evidence the
      // check came back.
      const plan = planPracticeRow(readRow({ ...sheet, licenceNumber: '605/1' }), [
        practice({ status: 'underCriminalCheck' }),
      ]);
      expect(plan.kind === 'fill' && plan.set['status']).toBe('issued');
    });
  });

  it('opens a cycle where every cycle the holder has is finished', () => {
    // `issued` and `rejected` end a cycle, and a fresh packet is a new row by design.
    const plan = planPracticeRow(readRow(sheet), [practice({ status: 'issued' })]);
    expect(plan.kind).toBe('create');
  });

  it('keeps «وفاة» on the row it belongs to', () => {
    const plan = planPracticeRow(readRow({ note: 'مؤمنة/وفاة' }), [practice()]);
    expect(plan.kind === 'fill' && plan.set.notes).toContain('وفاة');
  });

  it('writes nothing and reports where a stored number differs', () => {
    const plan = planPracticeRow(readRow({ ...sheet, licenceNumber: '605/1' }), [
      practice({ licenceNumber: '600/9' }),
    ]);
    expect(plan.conflicts).toEqual([{ field: 'licenceNumber', stored: '600/9', sheet: '605/1' }]);
  });
});
