// «حذف بصمة»: what the dialog sends for one finger or for all of them, the confirmation it reads
// out (the owner's sentence, and its Arabic), and «Deleted N, M left» from the branch server's answer.
import { describe, expect, it } from 'vitest';
import { CreateItFpCommandSchema, type ItFpCommandDto, type Locale } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import {
  commandNote,
  deleteFingerBody,
  deleteFingerConfirm,
  deleteFingerDone,
  deleteFingerOutcome,
  fingerLabel,
} from './fp-delete-finger';

const tOf = (locale: Locale) => (key: string, params?: Record<string, string | number>) =>
  translate(locale, key, params);
const KEY = '7e2b9c14-3d5a-4f6e-9b1c-2a8d0e4f6c55:1';
const person = { id: '4821', name: 'Sample person' };
const command = (
  over: Partial<ItFpCommandDto>,
): Pick<ItFpCommandDto, 'kind' | 'status' | 'result' | 'message'> => ({
  kind: 'delete_finger',
  status: 'succeeded',
  result: { fingers: [3], left: [6, 7], backup: 'backup-4821.json' },
  message: null,
  ...over,
});

describe('what «Delete» sends', () => {
  it('one finger as params.finger; all of them as no finger — both accepted by the API', () => {
    const one = deleteFingerBody(KEY, '4821', 3);
    expect(one).toEqual({
      kind: 'delete_finger',
      machineKey: KEY,
      userId: '4821',
      params: { finger: 3 },
    });
    const all = deleteFingerBody(KEY, '4821', 'all');
    expect(all).toEqual({ kind: 'delete_finger', machineKey: KEY, userId: '4821' });
    expect(CreateItFpCommandSchema.safeParse(one).success).toBe(true);
    expect(CreateItFpCommandSchema.safeParse(all).success).toBe(true);
    expect(CreateItFpCommandSchema.safeParse({ ...one, params: { finger: 10 } }).success).toBe(
      false,
    );
    expect(
      CreateItFpCommandSchema.safeParse({ kind: 'delete_finger', machineKey: KEY }).success,
    ).toBe(false);
  });
});

describe('the confirmation, in both languages', () => {
  it('reads the owner’s sentence in English', () => {
    const t = tOf('en');
    expect(deleteFingerConfirm(6, person, 'K40 - Front door', t)).toBe(
      'Right hand · Index of Sample person (ID 4821) is removed from K40 - Front door. The person and their attendance stay, and the branch server keeps a backup.',
    );
    expect(deleteFingerConfirm('all', person, 'K40 - Front door', t)).toBe(
      'All fingerprints of Sample person (ID 4821) are removed from K40 - Front door. The person and their attendance stay, and the branch server keeps a backup.',
    );
    // A person the machine has no name for is named by their ID.
    expect(deleteFingerConfirm(0, { id: '77', name: null }, 'K40', t)).toContain(
      'Left hand · Little of ID 77 (ID 77)',
    );
  });

  for (const locale of ['ar', 'en'] as Locale[]) {
    it(`names the finger, the person and the machine, with no raw key — ${locale}`, () => {
      const t = tOf(locale);
      for (const finger of [0, 4, 5, 9] as const) {
        const text = deleteFingerConfirm(finger, person, 'K40 - Front door', t);
        expect(text).toContain(fingerLabel(finger, t));
        expect(text).toContain('Sample person');
        expect(text).toContain('4821');
        expect(text).toContain('K40 - Front door');
        expect(text).not.toMatch(/it\.fp\.[A-Za-z_.]+|\{\{/u);
      }
      expect(deleteFingerConfirm('all', person, 'K40', t)).not.toMatch(/it\.fp\.[A-Za-z_.]+|\{\{/u);
    });
  }
});

describe('the branch server’s answer', () => {
  it('reads «Deleted N, M left» from which fingers went and which are left', () => {
    expect(deleteFingerOutcome(command({}))).toEqual({ deleted: 1, left: 2 });
    expect(deleteFingerOutcome(command({ result: { fingers: [0, 1, 2], left: [] } }))).toEqual({
      deleted: 3,
      left: 0,
    });
    expect(deleteFingerDone({ deleted: 1, left: 2 }, tOf('en'), 'en')).toBe('Deleted 1, 2 left');
    expect(deleteFingerDone({ deleted: 1, left: 2 }, tOf('ar'), 'ar')).not.toMatch(
      /it\.fp\.|\{\{/u,
    );
  });

  it('says nothing of the sort when it failed, gave no figures, or is another kind', () => {
    expect(deleteFingerOutcome(command({ status: 'failed' }))).toBeNull();
    expect(deleteFingerOutcome(command({ result: null }))).toBeNull();
    expect(deleteFingerOutcome(command({ result: { fingers: [3] } }))).toBeNull();
    expect(deleteFingerOutcome(command({ kind: 'enroll_finger' }))).toBeNull();
  });

  it('on the activity lists: the outcome when done, else the branch server’s words as they are', () => {
    const t = tOf('en');
    expect(commandNote(command({}), t, 'en')).toBe('Deleted 1, 2 left');
    const old = 'This branch server doesn’t know how to delete_finger. Update it';
    expect(commandNote(command({ status: 'failed', message: old, result: null }), t, 'en')).toBe(
      old,
    );
    expect(commandNote(command({ kind: 'sync', message: 'ok' }), t, 'en')).toBe('ok');
  });
});
