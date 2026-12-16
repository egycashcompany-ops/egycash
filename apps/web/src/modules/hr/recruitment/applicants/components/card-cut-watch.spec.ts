// HR lands on the applicant straight after saving, about ten seconds before the background job has
// cut the card out and stood it upright. The card panel looks again while a freshly filed front or
// back is still its first version — this says which cards keep it looking, and until when.
import { describe, expect, it } from 'vitest';
import { type FileDto, type NationalIdCardSide } from '@ecms/contracts';
import { CUT_WATCH_MS, cutAwaitedUntil } from './NationalIdCardPanel';

const FILED = '2026-12-15T10:00:00.000Z';
const filedAt = Date.parse(FILED);

const card = (
  side: NationalIdCardSide,
  fileVersion = 1,
  uploadedAt = FILED,
): { file: FileDto; side: NationalIdCardSide } => ({
  side,
  file: { id: `${side}-${fileVersion}`, fileVersion, uploadedAt } as FileDto,
});

describe('cutAwaitedUntil', () => {
  it('waits on a front or back that is still as it came', () => {
    expect(cutAwaitedUntil([card('front')])).toBe(filedAt + CUT_WATCH_MS);
    expect(cutAwaitedUntil([card('back')])).toBe(filedAt + CUT_WATCH_MS);
  });

  it('stops waiting once the card has been cut (its next version)', () => {
    expect(cutAwaitedUntil([card('front', 2), card('back', 2)])).toBe(0);
  });

  it('never waits on the holder’s photo, which is not cut', () => {
    expect(cutAwaitedUntil([card('portrait')])).toBe(0);
  });

  it('waits for the side filed last', () => {
    const later = '2026-12-15T10:00:30.000Z';
    expect(cutAwaitedUntil([card('front'), card('back', 1, later)])).toBe(
      Date.parse(later) + CUT_WATCH_MS,
    );
  });

  it('ignores a card whose filing time cannot be read', () => {
    expect(cutAwaitedUntil([card('front', 1, 'not a date')])).toBe(0);
  });
});
