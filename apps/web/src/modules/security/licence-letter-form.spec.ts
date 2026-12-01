// The packet's one form rule, as the dialog applies it (SEC-2a).
//
// The server refuses a second person on a letter that carries a signature under the row (400, and
// `security-licence-letters.spec.ts` pins it). This is the other side of that: a clerk who has
// picked nine guards for the batch sheet and then switches to the signed letter should see the
// list become one, not send nine and be told off.
//
// Both functions are pure, which is why they are tested here rather than through the dialog: what
// they decide is the whole of the rule, and a component test would be testing React.
import { describe, expect, it } from 'vitest';
import { SECURITY_LICENCE_LETTER_MAX_ROWS, SINGLE_PERSON_LETTER_KINDS } from '@ecms/contracts';
import {
  EMPTY_LETTER_FORM,
  withKind,
  withPicked,
  type LetterFormState,
} from './components/LicenceLetterDialog';

const form = (over: Partial<LetterFormState> = {}): LetterFormState => ({
  ...EMPTY_LETTER_FORM,
  ...over,
});

const THREE = ['e1', 'e2', 'e3'];

describe('withKind', () => {
  it('cuts the list to the FIRST person when the letter is signed for one', () => {
    for (const kind of SINGLE_PERSON_LETTER_KINDS) {
      const next = withKind(form({ picked: THREE }), kind);
      // The first the clerk chose, not an arbitrary survivor.
      expect(next.picked, kind).toEqual(['e1']);
      expect(next.kind, kind).toBe(kind);
    }
  });

  it('keeps everybody when the letter is the batch sheet', () => {
    expect(
      withKind(form({ picked: THREE, kind: 'stationReferral' }), 'companyRequest').picked,
    ).toEqual(THREE);
  });

  it('leaves an empty list empty, and the search alone', () => {
    const next = withKind(form({ search: 'محمود' }), 'stationReferral');
    expect(next.picked).toEqual([]);
    expect(next.search).toBe('محمود');
  });
});

describe('withPicked', () => {
  it('adds to the batch sheet, in the order they are picked', () => {
    let state = form();
    for (const id of THREE) state = withPicked(state, id);
    expect(state.picked).toEqual(THREE);
  });

  it('un-picks somebody already on the letter', () => {
    expect(withPicked(form({ picked: THREE }), 'e2').picked).toEqual(['e1', 'e3']);
  });

  it('REPLACES on a signed letter rather than adding — one row, one person', () => {
    const state = withPicked(form({ picked: ['e1'], kind: 'companyRequestSigned' }), 'e2');
    expect(state.picked).toEqual(['e2']);
  });

  it('stops at the cap rather than silently dropping somebody', () => {
    const full = Array.from({ length: SECURITY_LICENCE_LETTER_MAX_ROWS }, (_, i) => `e${i}`);
    const state = withPicked(form({ picked: full }), 'one-too-many');
    expect(state.picked).toEqual(full);
  });

  it('still un-picks at the cap — a full letter is not a stuck one', () => {
    const full = Array.from({ length: SECURITY_LICENCE_LETTER_MAX_ROWS }, (_, i) => `e${i}`);
    expect(withPicked(form({ picked: full }), 'e0').picked).toHaveLength(full.length - 1);
  });
});
