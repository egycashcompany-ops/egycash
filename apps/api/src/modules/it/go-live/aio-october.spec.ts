// The October all-in-ones reached the company by DEPLOYING — once: the run row is done in production.
// Their file held the company's serials, so it is not in the repository any more and neither process
// starts the step (a build carries no data, and an empty database gets none). What stays is held
// here: the file's shape and the owner's review («موافق على كل اقتراحاتك، طبّق الأربعة») on a
// SYNTHETIC file of `TEST-` serials, the device the copies are made from and the category they fall
// back to. The writing itself is proved against a real mongo in
// `tests/integration/it-go-live-aio-october.spec.ts`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  AioOctoberFileSchema,
  copySpecs,
  hasSpecs,
  inventoryCategoryFor,
  parseAioOctober,
  pickTemplate,
} from './aio-october-import';
import { IT_AIO_OCTOBER_MARK, resolveAioOctoberFile } from './aio-october';

const HERE = dirname(fileURLToPath(import.meta.url));
const API_ROOT = join(HERE, '..', '..', '..', '..');

/** Source with comments removed: a call commented out must not keep the guard green. */
const code = (path: string): string =>
  readFileSync(join(API_ROOT, path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const TEMPLATE = {
  name: 'Lenovo ThinkCentre neo 50a 24',
  manufacturer: 'Lenovo',
  model: 'ThinkCentre neo 50a 24',
  category: 'allInOne',
} as const;

describe('the October all-in-ones were registered by the deploy — once, and are not any more', () => {
  it.each(['src/server.ts', 'src/worker.ts'])('%s does not start it', (file) => {
    // Not even imported: the step is dormant, callable only by a test that hands it devices.
    expect(code(file)).not.toContain('startItAioOctoberGoLive');
  });

  it('finds no file in this tree — the data is not in the build', () => {
    expect(resolveAioOctoberFile()).toBeNull();
  });

  it('runs once per version of the file', () => {
    expect(IT_AIO_OCTOBER_MARK).toBe('go-live:it-aio-october-2026-10:v1');
    expect(IT_AIO_OCTOBER_MARK).toMatch(/:v\d+$/u);
  });

  it('waits for the inventory, whose device it copies and whose category it falls back to', () => {
    expect(code('src/modules/it/go-live/aio-october.ts')).toContain(
      'isItGoLiveRunDone(IT_INVENTORY_MARK)',
    );
  });
});

describe('a file in the reviewed shape — SYNTHETIC', () => {
  // The review's decisions, on invented serials: rows left out are simply not in the file (the
  // head office's two, already registered; a short scan of another row's device), so the rows
  // jump; every serial is the label's, without the barcode's «S».
  const file = parseAioOctober({
    source: 'test',
    branch: 'أكتوبر',
    template: TEMPLATE,
    devices: [
      { key: 'SN ايجي كاش صف 1', serial: 'TEST-AIO-01' },
      { key: 'SN ايجي كاش صف 2', serial: 'TEST-AIO-02' },
      { key: 'SN ايجي كاش صف 4', serial: 'TEST-AIO-04' },
    ],
  });

  it('is read row for row, the branch and the device the owner named with it', () => {
    expect(file.devices.map((device) => device.serial)).toEqual([
      'TEST-AIO-01',
      'TEST-AIO-02',
      'TEST-AIO-04',
    ]);
    expect(file.branch).toBe('أكتوبر');
    expect(file.template).toEqual(TEMPLATE);
  });

  it('names nobody — «ومش متسلم لحد»: a row is its key and its serial, and nothing else', () => {
    const named = { key: 'SN ايجي كاش صف 5', serial: 'TEST-AIO-05', holder: 'سامح ابوالفتوح' };
    expect(
      AioOctoberFileSchema.safeParse({
        source: 'test',
        branch: 'أكتوبر',
        template: TEMPLATE,
        devices: [named],
      }).success,
    ).toBe(false);
  });

  it('copies into the branches the inventory found, and no other', () => {
    expect(
      AioOctoberFileSchema.safeParse({
        source: 'test',
        branch: 'العاصمة الإدارية',
        template: TEMPLATE,
        devices: [{ key: 'a', serial: 'TEST-AIO-01' }],
      }).success,
    ).toBe(false);
  });
});

describe('a file keeps the register’s rules', () => {
  const accepts = (devices: { key: string; serial: string }[]) =>
    AioOctoberFileSchema.safeParse({
      source: 'test',
      branch: 'أكتوبر',
      template: TEMPLATE,
      devices,
    }).success;

  it('refuses a repeated row or serial — a serial without case', () => {
    expect(
      accepts([
        { key: 'a', serial: 'TEST-AIO-01' },
        { key: 'b', serial: 'TEST-AIO-02' },
      ]),
    ).toBe(true);
    expect(
      accepts([
        { key: 'a', serial: 'TEST-AIO-01' },
        { key: 'a', serial: 'TEST-AIO-02' },
      ]),
    ).toBe(false);
    expect(
      accepts([
        { key: 'a', serial: 'TEST-AIO-01' },
        { key: 'b', serial: 'test-aio-01' },
      ]),
    ).toBe(false);
  });
});

describe('«بنفس مواصفات» — the device the copies are made from', () => {
  const at = (day: number) => new Date(Date.UTC(2026, 9, day));
  const specs = { processor: 'Intel Core i5', memory: null, networkAdapters: [] };

  it('says a device has specifications when one row of the table is filled', () => {
    expect(hasSpecs(null)).toBe(false);
    expect(hasSpecs(undefined)).toBe(false);
    expect(hasSpecs({ processor: null, storage: '  ', networkAdapters: [] })).toBe(false);
    expect(hasSpecs({ storage: 'SSD' })).toBe(true);
    expect(hasSpecs({ networkAdapters: ['Realtek PCIe GbE'] })).toBe(true);
  });

  it('takes the one somebody filled the specifications in on, the latest edited of those', () => {
    const older = { id: 'older', specs, updatedAt: at(5) };
    const newer = { id: 'newer', specs, updatedAt: at(9) };
    const bare = { id: 'bare', specs: null, updatedAt: at(20) };
    expect(pickTemplate([older, bare, newer])?.id).toBe('newer');
  });

  it('takes the latest edited when none has any, and nothing when there is none', () => {
    const first = { id: 'first', specs: null, updatedAt: at(5) };
    const second = { id: 'second', updatedAt: at(9) };
    expect(pickTemplate([first, second])?.id).toBe('second');
    expect(pickTemplate([])).toBeNull();
  });

  // The inventory registered the head office's two in one write: the same moment, every boot.
  it('keeps the order it is given for two edited at the same moment', () => {
    const one = { id: 'one', specs: null, updatedAt: at(7) };
    const two = { id: 'two', specs: null, updatedAt: at(7) };
    expect(pickTemplate([one, two])?.id).toBe('one');
    expect(pickTemplate([two, one])?.id).toBe('two');
  });

  it('copies the table into an object of each copy’s own', () => {
    const template = { ...specs, networkAdapters: ['Realtek PCIe GbE'] };
    const copy = copySpecs(template);
    expect(copy).toEqual({
      processor: 'Intel Core i5',
      memory: null,
      systemType: null,
      storage: null,
      mediaDrive: null,
      displayAdapter: null,
      graphicsMemory: null,
      networkAdapters: ['Realtek PCIe GbE'],
    });
    expect(copy.networkAdapters).not.toBe(template.networkAdapters);
  });
});

describe('without the device on the register, the category the inventory files it under', () => {
  const category = (id: string, ar: string, isActive = true) => ({
    id,
    name: { ar, en: ar },
    isActive,
  });

  it('is the IT team’s all-in-one category when the register has one', () => {
    const live = [category('desktop', 'كمبيوتر مكتبي'), category('aio', 'كمبيوتر All in One')];
    expect(inventoryCategoryFor(live, 'allInOne')?.id).toBe('aio');
  });

  it('is the desktops’ when it has none — the inventory filed its all-in-ones there', () => {
    const live = [category('desktop', 'كمبيوتر مكتبي'), category('screen', 'شاشة')];
    expect(inventoryCategoryFor(live, 'allInOne')?.id).toBe('desktop');
  });

  it('is nothing — and the import refuses — when neither is there', () => {
    expect(inventoryCategoryFor([category('screen', 'شاشة')], 'allInOne')).toBeNull();
  });
});
