// The IT inventory reached the company by DEPLOYING — once: its run row is done in production. Its
// file held the company's serials and the sheet's names for whoever had a device, so it is not in
// the repository any more and neither process starts the step (a build carries no data, and an
// empty database gets none). What stays is held here: the file's shape and rules, on a SYNTHETIC
// file of invented devices, and the matching of branches and categories on spellings. The writing
// itself is proved against a real mongo in `tests/integration/it-go-live-inventory.spec.ts`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  InventoryFileSchema,
  foldName,
  matchBranches,
  matchCategories,
  parseInventory,
  type InventoryDevice,
  type LiveBranch,
} from './inventory-import';
import { resolveInventoryFile } from './inventory';

const HERE = dirname(fileURLToPath(import.meta.url));
const API_ROOT = join(HERE, '..', '..', '..', '..');

/** Source with comments removed: a call commented out must not keep the guard green. */
const code = (path: string): string =>
  readFileSync(join(API_ROOT, path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

describe('the inventory was imported by the deploy — once, and is not any more', () => {
  it.each(['src/server.ts', 'src/worker.ts'])('%s does not start it', (file) => {
    // Not even imported: the step is dormant, callable only by a test that hands it devices.
    expect(code(file)).not.toContain('startItInventoryGoLive');
  });

  it('finds no file in this tree — the data is not in the build', () => {
    expect(resolveInventoryFile()).toBeNull();
  });

  it('waits for the asset restart, which would otherwise delete what it wrote', () => {
    const source = code('src/modules/it/go-live/inventory.ts');
    expect(source).toContain('isItGoLiveRunDone(IT_ASSET_RESTART_MARK, session)');
  });
});

describe('a file in the reviewed shape — SYNTHETIC', () => {
  // Invented devices: `TEST-` serials, a code outside the company's range, a made-up holder.
  const device = (over: Partial<InventoryDevice>): InventoryDevice => ({
    key: 'HQ PC#1',
    category: 'desktop',
    name: 'Dell OptiPlex 3080',
    manufacturer: 'Dell',
    model: 'OptiPlex 3080',
    serial: 'TEST-INV-01',
    branch: 'المهندسين',
    holderCode: null,
    holder: null,
    location: null,
    accessories: [],
    storage: null,
    notes: null,
    ...over,
  });
  const file = (devices: InventoryDevice[]) => ({ source: 'test', devices });
  const accepts = (devices: InventoryDevice[]) =>
    InventoryFileSchema.safeParse(file(devices)).success;
  const devices = [
    // A head-office device the review settled: handed over by code alone.
    device({ holderCode: '9900001', holder: 'سامح ابوالفتوح' }),
    // One it did not settle: in stock, saying who the sheet had it with.
    device({
      key: 'HQ PC#2',
      serial: 'TEST-INV-02',
      holder: 'عقيد/نبيل عبدالقادر',
      notes: 'في الجرد مع: عقيد/نبيل عبدالقادر',
    }),
    // A branch device: in its branch's stock, whoever the sheet had it with.
    device({ key: 'Tanta#1', serial: 'TEST-INV-03', branch: 'طنطا', holder: 'وجدي الفرماوي' }),
    // The second of a repeated serial: registered without one.
    device({ key: 'IP Phone#1', category: 'ipPhone', name: 'Yealink T31P', serial: null }),
  ];

  it('is read as the review wrote it', () => {
    const { devices: read } = parseInventory(file(devices));
    expect(read.map((d) => [d.key, d.branch, d.holderCode])).toEqual([
      ['HQ PC#1', 'المهندسين', '9900001'],
      ['HQ PC#2', 'المهندسين', null],
      ['Tanta#1', 'طنطا', null],
      ['IP Phone#1', 'المهندسين', null],
    ]);
    expect(read[1]?.notes).toContain('في الجرد مع: عقيد/نبيل عبدالقادر');
  });

  it('hands over in the head office only — a branch device stays in its branch’s stock', () => {
    expect(accepts(devices)).toBe(true);
    expect(accepts([device({ branch: 'طنطا', holderCode: '9900001' })])).toBe(false);
  });

  it('gives a serial to one device only, and leaves the other without one', () => {
    expect(accepts([device({}), device({ key: 'HQ PC#2' })])).toBe(false);
    expect(accepts([device({}), device({ key: 'HQ PC#2', serial: null })])).toBe(true);
    expect(accepts([device({}), device({ serial: 'TEST-INV-02' })])).toBe(false);
  });

  it('carries a code from HR and nothing else of the person — no national ID, no other field', () => {
    expect(accepts([device({ holderCode: '29001010100001' })])).toBe(false);
    expect(
      InventoryFileSchema.safeParse(
        file([{ ...device({}), nationalId: '29001010100001' } as InventoryDevice]),
      ).success,
    ).toBe(false);
  });

  it('files only the kinds the sheets hold', () => {
    expect(
      accepts([device({ category: 'tablet' as unknown as InventoryDevice['category'] })]),
    ).toBe(false);
  });
});

describe('branches are found by their spellings, never created', () => {
  const live = (ar: string, status: LiveBranch['status'] = 'active'): LiveBranch => ({
    id: ar,
    name: { ar, en: ar },
    status,
  });

  it('folds hamza, taa marbuta and spacing', () => {
    expect(foldName('الأسكندرية')).toBe(foldName('الاسكندرية'));
    expect(foldName('لاب توب')).toBe(foldName('لابتوب'));
    expect(foldName('شاشة')).toBe(foldName('شاشه'));
  });

  it('finds every branch the sheets name, by any of its spellings', () => {
    const matches = matchBranches([
      live('المهندسين'),
      live('طنطا'),
      live('الاسكندرية'),
      live('اسيوط'),
      live('بور سعيد'),
      live('وصال'),
      live('6 أكتوبر'),
    ]);
    for (const [, match] of matches) expect(match.kind).toBe('found');
  });

  it('refuses a branch that is missing, retired or named twice', () => {
    const matches = matchBranches([live('طنطا', 'inactive'), live('الشروق'), live('وصال')]);
    expect(matches.get('المهندسين')?.kind).toBe('missing');
    expect(matches.get('طنطا')?.kind).toBe('inactive');
    expect(matches.get('الشروق')?.kind).toBe('ambiguous');
  });
});

describe('categories are the IT team’s own where they have one', () => {
  it('takes an existing category by any of its names, an active one first', () => {
    const matches = matchCategories([
      { id: 'aio', name: { ar: 'كمبيوتر All', en: 'AIO' }, isActive: true },
      { id: 'old-screen', name: { ar: 'شاشات', en: 'Screens' }, isActive: false },
      { id: 'screen', name: { ar: 'شاشه', en: 'Monitor' }, isActive: true },
    ]);
    expect(matches.get('allInOne')?.id).toBe('aio');
    expect(matches.get('screen')?.id).toBe('screen');
    expect(matches.get('laptop')).toBeNull();
    expect(matches.get('desktop')).toBeNull();
  });
});
