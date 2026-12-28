// The form of a row of the three short lists: what it opens with, what it requires, the body a create
// sends as the contracts read it, and that an edit sends only what changed.
import { describe, expect, it } from 'vitest';
import {
  CreateMarketingAreaSchema,
  CreateMarketingListRowSchema,
  CreateMarketingServiceSchema,
  UpdateMarketingListRowSchema,
} from '@ecms/contracts';
import { listRow } from '../screen-fixtures';
import {
  listRowChanges,
  listRowCreateBody,
  listRowFormFrom,
  listRowRequired,
  sortOrderOf,
} from './list-form';

const filled = { ...listRowFormFrom(null), nameAr: ' الدلتا ', nameEn: 'Delta' };

describe('a new row', () => {
  it('asks for both names, and a service for its line too', () => {
    expect(listRowRequired(listRowFormFrom(null), 'areas')).toEqual({
      nameAr: false,
      nameEn: false,
      line: true,
    });
    expect(listRowRequired(filled, 'services')).toEqual({
      nameAr: true,
      nameEn: true,
      line: false,
    });
  });

  it('sends a body the contract takes, trimmed, an empty order as 0 and no line on an area', () => {
    const body = listRowCreateBody(filled);
    expect(body).toEqual({ name: { ar: 'الدلتا', en: 'Delta' }, sortOrder: 0 });
    expect(CreateMarketingListRowSchema.safeParse(body).success).toBe(true);
    const service = listRowCreateBody({ ...filled, line: 'cashTransport', sortOrder: '3' });
    expect(CreateMarketingServiceSchema.parse(service)).toMatchObject({
      line: 'cashTransport',
      sortOrder: 3,
    });
  });

  it('sends the larger area an area is inside, and nothing for one that is inside none', () => {
    const insideAreaId = 'a'.repeat(24);
    const body = listRowCreateBody({ ...filled, insideAreaId });
    expect(CreateMarketingAreaSchema.parse(body)).toMatchObject({ insideAreaId });
    expect(CreateMarketingAreaSchema.parse(listRowCreateBody(filled)).insideAreaId).toBeNull();
  });
});

describe('the display order', () => {
  it('is a whole number within the contract’s bound', () => {
    expect(sortOrderOf('')).toBe(0);
    expect(sortOrderOf(' 12 ')).toBe(12);
    expect(sortOrderOf('100000')).toBe(100_000);
    for (const wrong of ['100001', '-1', '1.5', 'أ']) expect(sortOrderOf(wrong), wrong).toBeNaN();
    const atBound = (sortOrder: number) =>
      CreateMarketingListRowSchema.safeParse({ name: { ar: 'أ', en: 'A' }, sortOrder }).success;
    expect([atBound(100_000), atBound(100_001)]).toEqual([true, false]);
  });
});

describe('an edit', () => {
  const row = listRow({ line: 'atm', version: 7 });

  it('sends nothing when nothing changed', () => {
    expect(listRowChanges(listRowFormFrom(row), row)).toEqual({});
  });

  it('sends what changed and nothing else — a service’s line never', () => {
    const form = { ...listRowFormFrom(row), isActive: false, line: 'gold' as const };
    const changes = listRowChanges(form, row);
    expect(changes).toEqual({ isActive: false });
    expect(UpdateMarketingListRowSchema.safeParse({ ...changes, version: 7 }).success).toBe(true);
  });
});
