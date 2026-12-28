// Which people the employees list's «حساب» and «التفعيل» filters ask for together (owner, 2026-12-28).
import { describe, expect, it } from 'vitest';
import { accountStatesAsked } from './employee-account';

describe('accountStatesAsked', () => {
  it('leaves everybody when neither filter is set', () => {
    expect(accountStatesAsked({ account: undefined, activation: undefined })).toEqual([
      'noAccount',
      'notActivated',
      'activated',
    ]);
  });

  it('takes an account for either state of it', () => {
    expect(accountStatesAsked({ account: ['hasAccount'], activation: undefined })).toEqual([
      'notActivated',
      'activated',
    ]);
    expect(accountStatesAsked({ account: ['noAccount'], activation: undefined })).toEqual([
      'noAccount',
    ]);
  });

  it('never finds somebody without an account by their activation', () => {
    expect(
      accountStatesAsked({ account: undefined, activation: ['activated', 'notActivated'] }),
    ).toEqual(['notActivated', 'activated']);
    expect(accountStatesAsked({ account: ['noAccount'], activation: ['notActivated'] })).toEqual(
      [],
    );
  });
});
