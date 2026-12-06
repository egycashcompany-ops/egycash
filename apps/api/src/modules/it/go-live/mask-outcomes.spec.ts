// What an IT go-live run may keep of a phone, a SIM card or a device — the last four — and the
// one-off step that rewrites the outcomes stored before that rule, with no database. The database
// half is `tests/integration/it-go-live-mask-outcomes.spec.ts`.
//
// Every value here is SYNTHETIC: mobiles are «0100000» and four digits; SIM serials are «8920», a
// block of zeros and an index; device serials, tags and printed labels are «TEST-SN-nn»; IMEIs are
// fourteen zeros and one index digit — all zeros, so no real device's (a real IMEI starts with its
// maker's type code); employee codes are «99000xx»; names are invented.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { IT_MASK_OUTCOMES_MARK } from './mask-outcomes';
import {
  FIELD_VALUE_KEYS,
  PHONE_KEYS,
  SERIAL_KEYS,
  SIM_KEYS,
  kindOfKey,
  lastFour,
  maskKeyed,
  maskOutcome,
  maskText,
} from './masking';

const phone = (last: string): string => `0100000${last}`;
/** A SIM serial: 8920, zeros, one index digit — 19 digits, or 20 with `long`. */
const sim = (index: number, long = false): string =>
  `8920${'0'.repeat(long ? 15 : 14)}${String(index)}`;
/** A 15-digit IMEI: zeros and one index digit. */
const imei = (index: number): string => `${'0'.repeat(14)}${String(index)}`;
const serial = (index: number): string => `TEST-SN-${String(index).padStart(2, '0')}`;

const HERE = dirname(fileURLToPath(import.meta.url));
const API_ROOT = join(HERE, '..', '..', '..', '..');

/** Source with comments removed: a call commented out must not keep the guard green. */
const code = (path: string): string =>
  readFileSync(join(API_ROOT, path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

describe('lastFour', () => {
  it('names a phone, a SIM or a device by its last four, the way Fleet does', () => {
    expect(lastFour(phone('1234'))).toBe('•••• 1234');
    expect(lastFour(sim(7))).toBe('•••• 0007');
    expect(lastFour(serial(42))).toBe('•••• SN42');
    expect(lastFour('0100 000 1234')).toBe('•••• 1234');
  });
});

describe('the fields masked by their name', () => {
  it('knows each phone, SIM and device field — whatever its case', () => {
    for (const key of PHONE_KEYS) expect(kindOfKey(key), key).toBe('phone');
    for (const key of SIM_KEYS) expect(kindOfKey(key), key).toBe('sim');
    for (const key of SERIAL_KEYS) expect(kindOfKey(key), key).toBe('serial');
    expect(kindOfKey('IMEI')).toBe('serial');
    expect(kindOfKey('PhoneNumber')).toBe('phone');
  });

  it('names exactly the fields the stored IT outcomes hold such values in', () => {
    expect([...PHONE_KEYS]).toEqual([
      'phone',
      'phoneNumber',
      'mobile',
      'mobileNumber',
      'msisdn',
      'lineNumber',
    ]);
    expect([...SIM_KEYS]).toEqual(['simSerial', 'simSerialNumber', 'iccid']);
    expect([...SERIAL_KEYS]).toEqual([
      'serial',
      'serialNumber',
      'registerSerial',
      'deviceSerial',
      'imei',
      'imei1',
      'imei2',
      'tag',
      'externalTag',
    ]);
    expect([...FIELD_VALUE_KEYS]).toEqual(['value', 'register', 'sheetValue', 'old', 'new']);
  });

  // The branch custody's tag is a Dell's service tag, which the register keeps as its serial
  // (`newSerialOf`), and its printed label is the line's other identifier: both name a device.
  it('takes the branch custody’s tag and printed label for a device’s serial', () => {
    expect(kindOfKey('tag')).toBe('serial');
    expect(kindOfKey('externalTag')).toBe('serial');
  });

  it('leaves every other field to the free-text rules — names, codes, keys', () => {
    for (const key of [
      'key',
      'employeeCode',
      'holderCode',
      'assetCode',
      'existing',
      'name',
      'sheet',
      'row',
      'reason',
      'status',
      'formNumber',
      'field',
      'fields',
      'value',
      'register',
      'sheetValue',
      'old',
      'new',
      'serials',
    ]) {
      expect(kindOfKey(key), key).toBeNull();
    }
  });

  it('cuts the whole value, whatever it looks like, and counts it by its kind', () => {
    expect(maskKeyed(serial(3), 'serial')).toEqual({
      text: '•••• SN03',
      phones: 0,
      sims: 0,
      serials: 1,
    });
    expect(maskKeyed(phone('0026'), 'phone')).toMatchObject({ text: '•••• 0026', phones: 1 });
    expect(maskKeyed(sim(5), 'sim')).toMatchObject({ text: '•••• 0005', sims: 1 });
    expect(maskKeyed('ab-12', 'serial').text).toBe('•••• ab12');
  });

  it('keeps a blank value, one with no letter or digit, and one already cut — uncounted', () => {
    for (const text of ['', '   ', '-', '•••• SN03', '•••• 1234']) {
      expect(maskKeyed(text, 'serial'), text).toEqual({ text, phones: 0, sims: 0, serials: 0 });
    }
  });
});

describe('maskText — the values found by their shape inside any text', () => {
  it('masks a mobile with its 0, without it, and after +20 or 20', () => {
    expect(maskText(`الخط ${phone('0001')} مسجل`)).toEqual({
      text: 'الخط •••• 0001 مسجل',
      phones: 1,
      sims: 0,
      serials: 0,
    });
    expect(maskText('1000000002').text).toBe('•••• 0002');
    expect(maskText('+201000000003').text).toBe('•••• 0003');
    expect(maskText('201000000004').text).toBe('•••• 0004');
  });

  it('masks a 19- and a 20-digit ICCID as a SIM, and a 15-digit IMEI as a device', () => {
    expect(maskText(`sim ${sim(1)} and ${sim(2, true)}`)).toEqual({
      text: 'sim •••• 0001 and •••• 0002',
      phones: 0,
      sims: 2,
      serials: 0,
    });
    expect(maskText(`dup key: { imei: "${imei(9)}" }`)).toEqual({
      text: 'dup key: { imei: "•••• 0009" }',
      phones: 0,
      sims: 0,
      serials: 1,
    });
  });

  it('leaves what is not one of them alone — codes, dates, counts, ids, other runs', () => {
    for (const text of [
      '9900026 — موظف تجريبى',
      'AST-00012',
      '2026-11-30T08:00:00.000Z',
      '67 devices on 11 sheets',
      String(new Types.ObjectId('0000000000000000000000aa')),
      '6650123456789012345abcde',
      '1'.repeat(24),
      '1'.repeat(13),
      '01300000001',
      serial(4),
      'Orange صف 2',
    ]) {
      expect(maskText(text), text).toEqual({ text, phones: 0, sims: 0, serials: 0 });
    }
  });

  it('masking a masked text changes nothing', () => {
    const once = maskText(`${phone('0042')}, ${sim(3)}, ${imei(4)}`).text;
    expect(once).toBe('•••• 0042, •••• 0003, •••• 0004');
    expect(maskText(once)).toEqual({ text: once, phones: 0, sims: 0, serials: 0 });
  });
});

describe('maskOutcome — a stored outcome, through every list and object', () => {
  const at = new Date('2026-11-30T08:00:00.000Z');
  const id = new Types.ObjectId('0000000000000000000000bb');
  /** The shapes the IT steps wrote: lines by phone, devices by serial, pairs, free text. */
  const outcome = {
    handedOver: [
      { key: 'Orange صف 1', phoneNumber: phone('0001'), employeeCode: '9900006', formNumber: 41 },
    ],
    skipped: [
      {
        key: 'Orange صف 2',
        phoneNumber: phone('0002'),
        employeeCode: '9900007',
        reason: 'notInStock',
        status: 'assigned',
      },
    ],
    linesSkipped: [
      { key: 'Vodafone صف 3', field: 'phoneNumber', value: phone('0003') },
      { key: 'Vodafone صف 4', field: 'simSerial', value: sim(4) },
      { key: 'Vodafone صف 5', field: 'model', value: 'Model 7' },
    ],
    skippedSerials: [{ key: 'AIO صف 1', serial: serial(1), existing: 'AST-00007' }],
    corrected: [
      { key: 'specs صف 1', serial: serial(2), registerSerial: serial(3), assetCode: 'AST-00008' },
    ],
    // The branch custody's shape: the tag IS the new asset's serial number, and the printed label
    // is the line's other identifier.
    created: [
      {
        sheet: 'عهدة فرع تجريبى',
        row: 4,
        serial: serial(7),
        tag: serial(5),
        assetCode: 'AST-00009',
        serialNumber: serial(5),
        externalTag: serial(7),
        branch: 'فرع تجريبى',
      },
    ],
    filled: { 'specs.processor': 3, manufacturer: 1, externalTag: 2 },
    filledAssets: [
      {
        sheet: 'عهدة فرع تجريبى',
        row: 5,
        serial: null,
        tag: serial(8),
        assetCode: 'AST-00010',
        fields: ['externalTag', 'specs.processor'],
      },
    ],
    kept: [
      {
        sheet: 'عهدة فرع تجريبى',
        row: 6,
        serial: null,
        tag: serial(9),
        assetCode: 'AST-00011',
        field: 'externalTag',
        register: serial(10),
        sheetValue: serial(11),
      },
      {
        sheet: 'عهدة فرع تجريبى',
        row: 7,
        serial: null,
        tag: null,
        assetCode: 'AST-00012',
        field: 'specs.memory',
        register: '8 GB',
        sheetValue: '16 GB',
      },
    ],
    changes: [{ field: 'serialNumber', old: null, new: serial(12) }],
    devices: { handset: { imei: imei(6), imei2: null, serials: [serial(6)] } },
    deletedCodes: ['AST-00002', 'AST-00003'],
    note: `line ${phone('0010')} on SIM ${sim(11)}`,
    reason: 'AST-00005 is not on the register',
    lines: 12,
    firstReceipt: 40,
    lastReceipt: null,
    refused: false,
    keptAssetId: String(id),
    id,
    at,
  };

  it('cuts every phone, SIM and device serial, counts them, and keeps every other value', () => {
    const result = maskOutcome(outcome);
    expect({ phones: result.phones, sims: result.sims, serials: result.serials }).toEqual({
      phones: 4,
      sims: 2,
      serials: 13,
    });
    expect(result.value).toEqual({
      handedOver: [
        { key: 'Orange صف 1', phoneNumber: '•••• 0001', employeeCode: '9900006', formNumber: 41 },
      ],
      skipped: [
        {
          key: 'Orange صف 2',
          phoneNumber: '•••• 0002',
          employeeCode: '9900007',
          reason: 'notInStock',
          status: 'assigned',
        },
      ],
      linesSkipped: [
        { key: 'Vodafone صف 3', field: 'phoneNumber', value: '•••• 0003' },
        { key: 'Vodafone صف 4', field: 'simSerial', value: '•••• 0004' },
        { key: 'Vodafone صف 5', field: 'model', value: 'Model 7' },
      ],
      skippedSerials: [{ key: 'AIO صف 1', serial: '•••• SN01', existing: 'AST-00007' }],
      corrected: [
        {
          key: 'specs صف 1',
          serial: '•••• SN02',
          registerSerial: '•••• SN03',
          assetCode: 'AST-00008',
        },
      ],
      created: [
        {
          sheet: 'عهدة فرع تجريبى',
          row: 4,
          serial: '•••• SN07',
          tag: '•••• SN05',
          assetCode: 'AST-00009',
          serialNumber: '•••• SN05',
          externalTag: '•••• SN07',
          branch: 'فرع تجريبى',
        },
      ],
      // A count under a field's name stays a count.
      filled: { 'specs.processor': 3, manufacturer: 1, externalTag: 2 },
      filledAssets: [
        {
          sheet: 'عهدة فرع تجريبى',
          row: 5,
          serial: null,
          tag: '•••• SN08',
          assetCode: 'AST-00010',
          fields: ['externalTag', 'specs.processor'],
        },
      ],
      kept: [
        {
          sheet: 'عهدة فرع تجريبى',
          row: 6,
          serial: null,
          tag: '•••• SN09',
          assetCode: 'AST-00011',
          field: 'externalTag',
          register: '•••• SN10',
          sheetValue: '•••• SN11',
        },
        {
          sheet: 'عهدة فرع تجريبى',
          row: 7,
          serial: null,
          tag: null,
          assetCode: 'AST-00012',
          field: 'specs.memory',
          register: '8 GB',
          sheetValue: '16 GB',
        },
      ],
      changes: [{ field: 'serialNumber', old: null, new: '•••• SN12' }],
      // `serials` is not a field name of its own: its items are free text, and a «TEST-SN» stays.
      devices: { handset: { imei: '•••• 0006', imei2: null, serials: [serial(6)] } },
      deletedCodes: ['AST-00002', 'AST-00003'],
      note: 'line •••• 0010 on SIM •••• 0011',
      reason: 'AST-00005 is not on the register',
      lines: 12,
      firstReceipt: 40,
      lastReceipt: null,
      refused: false,
      keptAssetId: String(id),
      id,
      at,
    });
    expect(result.value.at).toBeInstanceOf(Date);
    expect(result.value.id).toBeInstanceOf(Types.ObjectId);
    // Every serial is cut but the one under `serials`, which is not a field name of its own.
    expect(JSON.stringify(result.value)).not.toMatch(/0100000\d{4}|8920000|TEST-SN-(?!06)\d{2}/u);
  });

  it('cuts every named field, nested in a list, and counts it by its kind', () => {
    const cases: [readonly string[], string, 'phones' | 'sims' | 'serials'][] = [
      [PHONE_KEYS, phone('0031'), 'phones'],
      [SIM_KEYS, sim(32), 'sims'],
      [SERIAL_KEYS, serial(33), 'serials'],
    ];
    for (const [keys, value, counted] of cases) {
      for (const key of keys) {
        const result = maskOutcome({ rows: [{ [key]: value, employeeCode: '9900011' }] });
        expect(result.value, key).toEqual({
          rows: [{ [key]: lastFour(value), employeeCode: '9900011' }],
        });
        expect(result[counted], key).toBe(1);
        expect(result.phones + result.sims + result.serials, key).toBe(1);
      }
    }
  });

  it('cuts what an entry holds of the field it names — and nothing of any other field', () => {
    for (const key of FIELD_VALUE_KEYS) {
      expect(maskOutcome({ field: 'externalTag', [key]: serial(13) }), key).toEqual({
        value: { field: 'externalTag', [key]: '•••• SN13' },
        phones: 0,
        sims: 0,
        serials: 1,
      });
      expect(maskOutcome({ field: 'phoneNumber', [key]: phone('0014') }).phones, key).toBe(1);
      expect(maskOutcome({ field: 'model', [key]: serial(15) }), key).toEqual({
        value: { field: 'model', [key]: serial(15) },
        phones: 0,
        sims: 0,
        serials: 0,
      });
    }
  });

  it('cuts a phone or serial a sheet held as a number, and keeps a count under the same name', () => {
    const asNumber = {
      handedOver: [{ phoneNumber: Number(phone('0021')), formNumber: Number(phone('0024')) }],
      devices: [{ imei: 10 ** 14 + 22, serialNumber: 100_023 }],
      filled: { externalTag: 3, serial: 99_999 },
    };
    expect(maskOutcome(asNumber)).toEqual({
      value: {
        handedOver: [{ phoneNumber: '•••• 0021', formNumber: Number(phone('0024')) }],
        devices: [{ imei: '•••• 0022', serialNumber: '•••• 0023' }],
        filled: { externalTag: 3, serial: 99_999 },
      },
      phones: 1,
      sims: 0,
      serials: 2,
    });
  });

  it('cuts a list of values under a field named for them, item by item', () => {
    expect(maskOutcome({ imei: [imei(1), imei(2)], phone: [phone('0003')] })).toEqual({
      value: { imei: ['•••• 0001', '•••• 0002'], phone: ['•••• 0003'] },
      phones: 1,
      sims: 0,
      serials: 2,
    });
  });

  it('is pure — the outcome handed in is not changed', () => {
    const before = JSON.stringify(outcome);
    maskOutcome(outcome);
    expect(JSON.stringify(outcome)).toBe(before);
  });

  it('is idempotent — a masked outcome comes back as it is, with nothing counted', () => {
    const once = maskOutcome(outcome).value;
    expect(maskOutcome(once)).toEqual({ value: once, phones: 0, sims: 0, serials: 0 });
  });

  it('a counts-only outcome has nothing to mask', () => {
    expect(maskOutcome({ items: 9, units: 120, created: 9, reused: [] })).toEqual({
      value: { items: 9, units: 120, created: 9, reused: [] },
      phones: 0,
      sims: 0,
      serials: 0,
    });
  });
});

describe('the step', () => {
  it('has its own run key, versioned', () => {
    expect(IT_MASK_OUTCOMES_MARK).toBe('go-live:it-mask-outcomes:v1');
    expect(IT_MASK_OUTCOMES_MARK).toMatch(/:v\d+$/u);
  });

  it('reads only the IT run rows and writes only `outcome`, never deleting', () => {
    const source = code('src/modules/it/go-live/mask-outcomes.ts');
    expect(source).toContain('{ key: { $ne: IT_MASK_OUTCOMES_MARK } }');
    expect(source).toContain('{ $set: { outcome: masked.value } }');
    expect(source).not.toMatch(/updateMany|deleteMany|deleteOne|findOneAndDelete|replaceOne/u);
    // No IT line, device or receipt is read: only the run rows.
    expect(source).not.toMatch(/ItAssetModel|ItMobileLineModel|ItCustodyReceiptModel/u);
    expect(source).not.toMatch(/from '\.\.\/\.\.\/(?!\.\.)/u);
  });

  it('writes its run row only after a clean pass, and asks again inside the transaction', () => {
    const source = code('src/modules/it/go-live/mask-outcomes.ts');
    const unfinished = source.indexOf("if (counts.failed > 0) return { status: 'unfinished'");
    const record = source.indexOf('recordItGoLiveRun(IT_MASK_OUTCOMES_MARK');
    expect(unfinished).toBeGreaterThan(-1);
    expect(record).toBeGreaterThan(unfinished);
    expect(source.slice(unfinished, record)).toContain(
      'isItGoLiveRunDone(IT_MASK_OUTCOMES_MARK, session)',
    );
    expect(source).toMatch(
      /startItMaskOutcomesGoLive\s*=\s*\(\):\s*void\s*=>\s*\{\s*\n\s*if \(isTest\) return;/u,
    );
  });
});

describe('the masking is started by the deploy', () => {
  it('the api starts it after booting, right after Fleet’s masking, not awaited', () => {
    const source = code('src/server.ts');
    const fleet = source.indexOf('startMaskOutcomesGoLive();');
    const ours = source.indexOf('startItMaskOutcomesGoLive();');
    expect(fleet).toBeGreaterThan(source.indexOf('bootPlatform('));
    expect(ours).toBeGreaterThan(fleet);
    expect(source).not.toContain('await startItMaskOutcomesGoLive');
  });

  // Not the worker: it boots the new build first, and the api is the one that serves IT.
  it('the worker does not', () => {
    expect(code('src/worker.ts')).not.toContain('startItMaskOutcomesGoLive');
  });
});
