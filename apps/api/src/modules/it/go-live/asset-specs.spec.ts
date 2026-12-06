// The devices' specifications reached the company by DEPLOYING — once: the run row is done in
// production. Their file held the company's serials, so it is not in the repository any more and
// neither process starts the step (a build carries no data, and an empty database gets none). What
// stays is held here: the file's shape and the owner's review («موافق على كل اقتراحاتك، طبّق
// الأربعة») on a SYNTHETIC file of `TEST-` serials, and the rule «وتزودها»: added where the device
// has none, never overwritten. The writing itself is proved against a real mongo in
// `tests/integration/it-go-live-asset-specs.spec.ts`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  AssetSpecsFileSchema,
  filledSpecs,
  parseAssetSpecs,
  planAssetSpecs,
  sameSpec,
  targetSerial,
  type AssetSpecsRow,
  type RegisterDevice,
} from './asset-specs-import';
import { IT_ASSET_SPECS_MARK, resolveAssetSpecsFile, specsHistoryNote } from './asset-specs';

const HERE = dirname(fileURLToPath(import.meta.url));
const API_ROOT = join(HERE, '..', '..', '..', '..');

/** Source with comments removed: a call commented out must not keep the guard green. */
const code = (path: string): string =>
  readFileSync(join(API_ROOT, path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

describe('the devices’ specifications were added by the deploy — once, and are not any more', () => {
  it.each(['src/server.ts', 'src/worker.ts'])('%s does not start it', (file) => {
    // Not even imported: the step is dormant, callable only by a test that hands it rows.
    expect(code(file)).not.toContain('startItAssetSpecsGoLive');
  });

  it('finds no file in this tree — the data is not in the build', () => {
    expect(resolveAssetSpecsFile()).toBeNull();
  });

  it('runs once per version of the file', () => {
    expect(IT_ASSET_SPECS_MARK).toBe('go-live:it-asset-specs-2026-10:v1');
    expect(IT_ASSET_SPECS_MARK).toMatch(/:v\d+$/u);
  });

  it('waits for the inventory, which registered the devices', () => {
    expect(code('src/modules/it/go-live/asset-specs.ts')).toContain(
      'isItGoLiveRunDone(IT_INVENTORY_MARK)',
    );
  });

  it('writes each device only as it was read, inside one transaction', () => {
    const source = code('src/modules/it/go-live/asset-specs.ts');
    expect(source).toContain('...versionOf(row)');
    expect(source).toContain('$inc: { __v: 1 }');
  });
});

describe('a file in the reviewed shape — SYNTHETIC', () => {
  const sheetRow = (n: number, over: Partial<AssetSpecsRow> = {}): AssetSpecsRow => ({
    key: `جرد الأجهزة صف ${String(n)}`,
    serial: `TEST-SN-${String(n).padStart(2, '0')}`,
    registerSerial: null,
    processor: 'Intel Core i5',
    memory: '8 GB',
    storage: 'SSD',
    ...over,
  });
  const { devices } = parseAssetSpecs({
    source: 'test',
    devices: [
      sheetRow(2),
      sheetRow(3, { processor: 'Intel Core i7', memory: '16 GB', storage: 'HDD' }),
      // A serial the sheet mistyped, looked for under the register's spelling.
      sheetRow(4, { serial: 'TEST-SN-O4', registerSerial: 'TEST-SN-04' }),
    ],
  });

  it('looks for a mistyped serial under the register’s spelling — and only that one', () => {
    expect(devices.map(targetSerial)).toEqual(['TEST-SN-02', 'TEST-SN-03', 'TEST-SN-04']);
  });

  // The sheet says whose desk and which department; none of it travels.
  it('carries the device and nothing else — no employee, department or national ID', () => {
    const named = { ...sheetRow(5), employee: 'سامح ابوالفتوح' } as AssetSpecsRow;
    expect(AssetSpecsFileSchema.safeParse({ source: 'test', devices: [named] }).success).toBe(
      false,
    );
    const placed = { ...sheetRow(5), department: 'الحسابات' } as AssetSpecsRow;
    expect(AssetSpecsFileSchema.safeParse({ source: 'test', devices: [placed] }).success).toBe(
      false,
    );
  });
});

describe('a file keeps the register’s rules', () => {
  const row = (over: Partial<AssetSpecsRow>): AssetSpecsRow => ({
    key: 'جرد الأجهزة صف 2',
    serial: 'TEST-SN-01',
    registerSerial: null,
    processor: 'Intel Core i7',
    memory: '8 GB',
    storage: 'SSD',
    ...over,
  });
  const accepts = (devices: AssetSpecsRow[]) =>
    AssetSpecsFileSchema.safeParse({ source: 'test', devices }).success;

  it('refuses a repeated row, or two rows for one device', () => {
    expect(accepts([row({}), row({ key: 'b', serial: 'TEST-SN-02' })])).toBe(true);
    expect(accepts([row({}), row({ serial: 'TEST-SN-02' })])).toBe(false);
    expect(accepts([row({}), row({ key: 'b', serial: 'test-sn-01' })])).toBe(false);
    expect(accepts([row({}), row({ key: 'b', serial: 'X', registerSerial: 'TEST-SN-01' })])).toBe(
      false,
    );
  });

  it('refuses a correction that changes nothing', () => {
    expect(accepts([row({ registerSerial: 'test-sn-01' })])).toBe(false);
  });
});

describe('«وتزودها» — added where the device has none, never overwritten', () => {
  const row = (serial: string, over: Partial<AssetSpecsRow> = {}): AssetSpecsRow => ({
    key: `row ${serial}`,
    serial,
    registerSerial: null,
    processor: 'Intel Core i7',
    memory: '8 GB',
    storage: 'SSD',
    ...over,
  });
  const device = (
    serialNumber: string,
    specs: NonNullable<RegisterDevice['specs']> | null,
  ): RegisterDevice => ({
    id: serialNumber,
    assetCode: `AST-${serialNumber}`,
    serialNumber,
    specs,
  });

  it('fills every row of a device that has no specifications at all', () => {
    const [decision] = planAssetSpecs([row('TEST-SN-01')], [device('TEST-SN-01', null)]);
    expect(decision).toMatchObject({
      kind: 'found',
      fill: { processor: 'Intel Core i7', memory: '8 GB', storage: 'SSD' },
      kept: [],
    });
  });

  it('keeps a typed value, reporting it only when the sheet disagrees', () => {
    const typed = device('TEST-SN-02', {
      processor: 'Intel Core i5',
      memory: '  ',
      storage: 'ssd',
    });
    const [decision] = planAssetSpecs([row('TEST-SN-02')], [typed]);
    expect(decision).toMatchObject({
      kind: 'found',
      fill: { memory: '8 GB' },
      kept: [
        {
          key: 'row TEST-SN-02',
          assetCode: 'AST-TEST-SN-02',
          field: 'processor',
          kept: 'Intel Core i5',
          sheet: 'Intel Core i7',
        },
      ],
    });
    expect(decision?.kind === 'found' ? Object.keys(decision.fill) : []).toEqual(['memory']);
  });

  it('reads two spellings of one value as one', () => {
    expect(sameSpec('8GB', '8 GB')).toBe(true);
    expect(sameSpec('intel core i7', 'Intel Core i7')).toBe(true);
    expect(sameSpec('Core i7', 'Intel Core i7')).toBe(false);
  });

  it('finds a device without case, under the register’s spelling of a mistyped serial', () => {
    const decisions = planAssetSpecs(
      [row('TEST-SN-03'), row('TEST-SN-O4', { registerSerial: 'TEST-SN-04' })],
      [device('test-sn-03', null), device('TEST-SN-04', null), device('TEST-SN-O4', null)],
    );
    expect(decisions.map((d) => (d.kind === 'found' ? d.device.assetCode : d.kind))).toEqual([
      'AST-test-sn-03',
      'AST-TEST-SN-04',
    ]);
  });

  it('reports a serial the register does not hold, and never guesses between two', () => {
    const decisions = planAssetSpecs(
      [row('NOPE123'), row('AB12345')],
      [device('AB12345', null), device('ab12345', null)],
    );
    expect(decisions.map((d) => d.kind)).toEqual(['notFound', 'ambiguous']);
    expect(decisions[1]).toMatchObject({ assetCodes: ['AST-AB12345', 'AST-ab12345'] });
  });

  it('leaves every other row of the table as it was, and makes the table when there is none', () => {
    const current = {
      processor: 'Intel Core i5',
      memory: null,
      systemType: '64-bit',
      storage: null,
      mediaDrive: null,
      displayAdapter: 'Intel UHD Graphics',
      graphicsMemory: null,
      networkAdapters: ['Intel Ethernet I219-LM'],
    };
    expect(filledSpecs(current, { memory: '8 GB', storage: 'SSD' })).toEqual({
      ...current,
      memory: '8 GB',
      storage: 'SSD',
    });
    expect(filledSpecs(undefined, { processor: 'Intel Core i7' })).toEqual({
      processor: 'Intel Core i7',
      memory: null,
      systemType: null,
      storage: null,
      mediaDrive: null,
      displayAdapter: null,
      graphicsMemory: null,
      networkAdapters: [],
    });
  });

  it('names the rows it filled in the device’s history, as the asset screen names them', () => {
    expect(specsHistoryNote(['processor', 'memory', 'storage'])).toBe(
      'أُضيفت المواصفات من ملف «جرد الأجهزة» — أكتوبر 2026: المعالج، إجمالي ذاكرة النظام، إجمالي سعة الأقراص الصلبة',
    );
  });
});
