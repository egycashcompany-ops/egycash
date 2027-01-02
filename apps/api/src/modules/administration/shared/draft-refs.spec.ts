// How a draft is named to the reader of a document it stands beside: by whoever began it and its Cairo day,
// for it has no number, and by nobody once their account is gone; and the same in the words of a refusal.
import type { LocalizedString } from '@ecms/contracts';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { draftRefOf, draftSaid, writerOf } from './draft-refs';

const [MONA, HALA, NAMELESS, GONE] = [
  '64a0000000000000000000f1',
  '64a0000000000000000000f2',
  '64a0000000000000000000f3',
  '64a0000000000000000000f4',
];
const writers = new Map<string, { displayName: LocalizedString }>([
  [MONA, { displayName: { ar: 'منى سمير', en: 'Mona Samir' } }],
  [HALA, { displayName: { ar: '', en: 'Hala Adel' } }],
  [NAMELESS, { displayName: { ar: '', en: '' } }],
]);
const draft = (createdBy: string) => ({
  _id: new Types.ObjectId(),
  createdBy: new Types.ObjectId(createdBy),
  // Half past midnight in Cairo, of the day after.
  createdAt: new Date('2026-12-25T22:30:00.000Z'),
});

describe('a draft beside another document', () => {
  it('is its id, whoever began it, and the day, which is Cairo’s', () => {
    const ref = draft(MONA);
    expect(draftRefOf(ref, writers)).toEqual({
      id: String(ref._id),
      writtenBy: { ar: 'منى سمير', en: 'Mona Samir' },
      day: '2026-12-26',
    });
  });

  it('is nobody’s once the account that began it is gone', () => {
    expect(draftRefOf(draft(GONE), writers)).toMatchObject({ writtenBy: null, day: '2026-12-26' });
    expect(writerOf(draft(GONE), writers)).toBeNull();
  });
});

it('a refusal says the one name that is on file, or a dash, and the day', () => {
  expect([MONA, HALA, NAMELESS, GONE].map((who) => draftSaid(draft(who), writers))).toEqual([
    { writtenBy: 'منى سمير', day: '2026-12-26' },
    { writtenBy: 'Hala Adel', day: '2026-12-26' },
    { writtenBy: '—', day: '2026-12-26' },
    { writtenBy: '—', day: '2026-12-26' },
  ]);
});
