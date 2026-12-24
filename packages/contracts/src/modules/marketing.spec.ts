// Marketing and Contracts' wire shapes: a client's code read back only as the formatter writes it,
// the bounds a client's lists keep, a service whose line no edit takes, and a save of branches' areas
// that names each branch once.
import { describe, expect, it } from 'vitest';
import {
  CreateMarketingClientSchema,
  CreateMarketingListRowSchema,
  CreateMarketingServiceSchema,
  MARKETING_BRANCH_AREA_MAX_CHANGES,
  MARKETING_CLIENT_MAX_CONTACTS,
  SaveMarketingBranchAreasSchema,
  UpdateMarketingClientSchema,
  UpdateMarketingListRowSchema,
  formatMarketingClientCode,
  parseMarketingClientCode,
} from './marketing.js';

const name = { ar: 'عميل تجريبي', en: 'Sample client' };
const id = (n: number): string => n.toString(16).padStart(24, '0');

describe('a client’s code', () => {
  it('reads back as the number it was given, past five digits too', () => {
    for (const seq of [1, 42, 99_999, 100_000]) {
      expect(parseMarketingClientCode(formatMarketingClientCode(seq))).toBe(seq);
    }
    expect(formatMarketingClientCode(1)).toBe('CL-00001');
  });

  it('is nothing for a text the formatter does not write', () => {
    for (const text of ['CL-1', 'CL-00000', 'CL-000042', 'SUP-00001', 'CL-00001 ', '']) {
      expect(parseMarketingClientCode(text), text).toBeNull();
    }
  });
});

describe('a client', () => {
  it('needs both names and a kind, and starts with no contacts', () => {
    expect(CreateMarketingClientSchema.parse({ name, kind: 'bank' })).toEqual({
      name,
      kind: 'bank',
      contacts: [],
    });
    expect(CreateMarketingClientSchema.safeParse({ name }).success).toBe(false);
    expect(
      CreateMarketingClientSchema.safeParse({ name: { ar: 'ـــ', en: 'x' }, kind: 'bank' }).success,
    ).toBe(false);
  });

  it('may come with the row it is made from, and never with a code', () => {
    const link = { source: 'operationsBank', sourceId: id(1) };
    expect(CreateMarketingClientSchema.parse({ name, kind: 'bank', link }).link).toEqual(link);
    for (const extra of [
      { code: 'CL-00001' },
      { nameKey: 'x' },
      { link: { ...link, source: 'suppliers' } },
    ]) {
      expect(CreateMarketingClientSchema.safeParse({ name, kind: 'bank', ...extra }).success).toBe(
        false,
      );
    }
  });

  it('holds at most 20 contacts', () => {
    const contacts = Array.from({ length: MARKETING_CLIENT_MAX_CONTACTS + 1 }, (_, i) => ({
      name: `جهة ${String(i)}`,
    }));
    const body = (count: number) => ({ version: 0, contacts: contacts.slice(0, count) });
    expect(UpdateMarketingClientSchema.safeParse(body(20)).success).toBe(true);
    expect(UpdateMarketingClientSchema.safeParse(body(21)).success).toBe(false);
  });
});

describe('the short lists', () => {
  it('takes a service’s line when it is added, and in no edit', () => {
    expect(CreateMarketingServiceSchema.parse({ name, line: 'cashTransport' })).toEqual({
      name,
      line: 'cashTransport',
      sortOrder: 0,
    });
    expect(CreateMarketingServiceSchema.safeParse({ name }).success).toBe(false);
    expect(UpdateMarketingListRowSchema.safeParse({ version: 0, line: 'atm' }).success).toBe(false);
    expect(CreateMarketingListRowSchema.safeParse({ name, line: 'atm' }).success).toBe(false);
  });
});

describe('a save of branches’ areas', () => {
  const change = (n: number) => ({ branchId: id(n), seenAreaId: null, areaId: id(9999) });

  it('takes from one branch to 200, each once', () => {
    const many = Array.from({ length: MARKETING_BRANCH_AREA_MAX_CHANGES + 1 }, (_, i) =>
      change(i + 1),
    );
    const save = (changes: unknown[]): boolean =>
      SaveMarketingBranchAreasSchema.safeParse({ changes }).success;
    expect(save([])).toBe(false);
    expect(save(many.slice(0, 200))).toBe(true);
    expect(save(many)).toBe(false);
    expect(save([change(10), { ...change(10), branchId: id(10).toUpperCase() }])).toBe(false);
  });

  it('says what the person saw, and may clear an area', () => {
    expect(
      SaveMarketingBranchAreasSchema.safeParse({
        changes: [{ branchId: id(1), seenAreaId: id(2), areaId: null }],
      }).success,
    ).toBe(true);
    expect(
      SaveMarketingBranchAreasSchema.safeParse({ changes: [{ branchId: id(1), areaId: id(2) }] })
        .success,
    ).toBe(false);
  });
});
