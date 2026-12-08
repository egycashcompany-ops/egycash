// «إضافي السائقين» — the period's workbook, the period it covers, and what an edit sends.
//
// The owner asked the export for one thing: for a chosen period, the drivers' names each with the
// NUMBER of extra shifts they had. These are the rows of that sheet, read as data.
import { describe, expect, it } from 'vitest';
import {
  FLEET_DRIVER_EXTRA_MAX_PERIOD_DAYS,
  ListFleetDriverExtrasQuerySchema,
  type FleetDriverExtraDto,
  type FleetDriverExtraSummaryDto,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import {
  cairoMonthRange,
  driverExtraChanges,
  driverExtraForm,
  driverExtraListRow,
  driverExtraSummarySheet,
  driverNameOf,
  driverWho,
  dutyNameOf,
  isDuplicateExtraDay,
  summaryPeriod,
  ymdParam,
} from './driver-extras';

const DRIVER_A = '64b1f0eeeeeeeeeeeeeeee01';
const DRIVER_B = '64b1f0eeeeeeeeeeeeeeee02';
/** A driver the roster does not carry. */
const STRANGER = '64b1f0eeeeeeeeeeeeeeee99';
const ATM = '64b1f0cccccccccccccccc01';
const OPERATIONS = '64b1f0cccccccccccccccc02';
const STANDBY = '64b1f0cccccccccccccccc03';
/** A duty the catalog cannot name. */
const UNNAMED = '64b1f0cccccccccccccccc77';

const LABELS = {
  code: 'كود الموظف',
  driver: 'السائق',
  count: 'عدد مرات الإضافي',
  totals: 'الإجمالي',
};
/** The catalog's own order: ATM, then عمليات, then احتياطي. */
const DUTIES = [
  { id: ATM, name: 'ATM' },
  { id: OPERATIONS, name: 'عمليات' },
  { id: STANDBY, name: 'احتياطي' },
];
/** On the roster, with a code, but with no name — the screen draws him as the id's tail. */
const NAMELESS = '64b1f0eeeeeeeeeeeeeeee03';
/** On the roster with a name and no code. */
const CODELESS = '64b1f0eeeeeeeeeeeeeeee04';
const PEOPLE = new Map([
  [DRIVER_A, { code: 'D-501', fullNameAr: 'سائق أول' }],
  [DRIVER_B, { code: 'D-502', fullNameAr: 'سائق ثان' }],
  [NAMELESS, { code: 'D-503', fullNameAr: '' }],
  [CODELESS, { code: '', fullNameAr: 'سائق رابع' }],
]);

const summary = (rows: FleetDriverExtraSummaryDto['rows']): FleetDriverExtraSummaryDto => ({
  from: '2026-11-01',
  to: '2026-11-30',
  total: rows.reduce((sum, row) => sum + row.count, 0),
  rows,
});

describe('the period summary sheet', () => {
  const sheet = driverExtraSummarySheet({
    summary: summary([
      {
        employeeId: DRIVER_A,
        count: 5,
        byDuty: [
          { dutyId: STANDBY, count: 2 },
          { dutyId: ATM, count: 3 },
        ],
      },
      { employeeId: DRIVER_B, count: 1, byDuty: [{ dutyId: ATM, count: 1 }] },
    ]),
    duties: DUTIES,
    people: PEOPLE,
    labels: LABELS,
  });

  it('heads a column for each duty the period HAS, in the catalog’s order — none for an unworked one', () => {
    expect(sheet.header).toEqual(['كود الموظف', 'السائق', 'ATM', 'احتياطي', 'عدد مرات الإضافي']);
  });

  it('writes one line per driver: the code, the name, each duty’s count, and the number in all', () => {
    expect(sheet.rows).toEqual([
      ['D-501', 'سائق أول', 3, 2, 5],
      ['D-502', 'سائق ثان', 1, 0, 1],
    ]);
  });

  it('keeps the counts as numbers, so the sheet sums them', () => {
    for (const row of sheet.rows) {
      for (const cell of row.slice(2)) expect(typeof cell).toBe('number');
    }
  });

  it('totals every duty column and the whole period under them', () => {
    expect(sheet.totals).toEqual(['', 'الإجمالي', 4, 2, 6]);
  });

  it('names a driver who is not on the roster by the id’s tail, and a duty it cannot name the same way', () => {
    const odd = driverExtraSummarySheet({
      summary: summary([
        {
          employeeId: STRANGER,
          count: 2,
          byDuty: [
            { dutyId: UNNAMED, count: 1 },
            { dutyId: OPERATIONS, count: 1 },
          ],
        },
      ]),
      duties: DUTIES,
      people: PEOPLE,
      labels: LABELS,
    });
    // The duties the catalog names first, in its order; the unnamed one after them, kept apart.
    expect(odd.header).toEqual([
      'كود الموظف',
      'السائق',
      'عمليات',
      UNNAMED.slice(-8),
      'عدد مرات الإضافي',
    ]);
    expect(odd.rows).toEqual([['', STRANGER.slice(-8), 1, 1, 2]]);
    expect(odd.totals).toEqual(['', 'الإجمالي', 1, 1, 2]);
  });

  it('names a driver the roster carries with an EMPTY name by the id’s tail — never an empty cell', () => {
    const blank = driverExtraSummarySheet({
      summary: summary([{ employeeId: NAMELESS, count: 1, byDuty: [{ dutyId: ATM, count: 1 }] }]),
      duties: DUTIES,
      people: PEOPLE,
      labels: LABELS,
    });
    expect(blank.rows).toEqual([['D-503', NAMELESS.slice(-8), 1, 1]]);
  });

  it('an empty period is a header and a totals line of nothing — no duty columns', () => {
    const none = driverExtraSummarySheet({
      summary: summary([]),
      duties: DUTIES,
      people: PEOPLE,
      labels: LABELS,
    });
    expect(none.header).toEqual(['كود الموظف', 'السائق', 'عدد مرات الإضافي']);
    expect(none.rows).toEqual([]);
    expect(none.totals).toEqual(['', 'الإجمالي', 0]);
  });
});

describe('a driver named one way on both sheets and the delete dialog — as `DriverCell` draws him', () => {
  it('is the roster’s name, else the id’s tail — an empty name is no name', () => {
    expect(driverNameOf(DRIVER_A, PEOPLE)).toBe('سائق أول');
    expect(driverNameOf(CODELESS, PEOPLE)).toBe('سائق رابع');
    expect(driverNameOf(NAMELESS, PEOPLE), 'on the roster with an empty name').toBe(
      NAMELESS.slice(-8),
    );
    expect(driverNameOf(STRANGER, PEOPLE), 'not on the roster').toBe(STRANGER.slice(-8));
    expect(driverNameOf(DRIVER_A, new Map()), 'the roster could not be read').toBe(
      DRIVER_A.slice(-8),
    );
  });

  it('says who a record is about: the name and the code, or the id’s tail without a code', () => {
    expect(driverWho(DRIVER_A, PEOPLE)).toBe('سائق أول (D-501)');
    expect(driverWho(CODELESS, PEOPLE), 'no code, no empty brackets').toBe('سائق رابع');
    // The screen draws these two as the id's tail and no code; so does the dialog.
    expect(driverWho(NAMELESS, PEOPLE)).toBe(NAMELESS.slice(-8));
    expect(driverWho(STRANGER, PEOPLE)).toBe(STRANGER.slice(-8));
  });

  it('names «التمام» from the catalog, or by the id’s tail it cannot name', () => {
    const names = new Map([[ATM, 'ATM']]);
    expect(dutyNameOf(ATM, names)).toBe('ATM');
    expect(dutyNameOf(UNNAMED, names)).toBe(UNNAMED.slice(-8));
  });

  it('writes the list’s line: the day, the code, the driver, «التمام», the notes', () => {
    const row = (employeeId: string, notes: string | null): FleetDriverExtraDto => ({
      id: 'x1',
      employeeId,
      date: '2026-11-05T00:00:00.000Z',
      dutyId: ATM,
      notes,
      version: 0,
      createdAt: '2026-11-05T08:00:00.000Z',
      updatedAt: '2026-11-05T08:00:00.000Z',
    });
    const names = new Map([[ATM, 'ATM']]);
    expect(driverExtraListRow(row(DRIVER_A, 'بدل غياب'), PEOPLE, names)).toEqual([
      '2026/11/05',
      'D-501',
      'سائق أول',
      'ATM',
      'بدل غياب',
    ]);
    // The rule the summary sheet keeps: an empty name is the id's tail, not an empty cell.
    expect(driverExtraListRow(row(NAMELESS, null), PEOPLE, names)).toEqual([
      '2026/11/05',
      'D-503',
      NAMELESS.slice(-8),
      'ATM',
      '',
    ]);
    expect(driverExtraListRow(row(STRANGER, null), PEOPLE, new Map())).toEqual([
      '2026/11/05',
      '',
      STRANGER.slice(-8),
      ATM.slice(-8),
      '',
    ]);
  });
});

describe('the period «ملخص الفترة» covers', () => {
  // 2026-11-30 23:30 UTC is already 1 December in Cairo.
  const now = new Date('2026-11-30T23:30:00.000Z');

  it('is the CAIRO month while neither date is set', () => {
    expect(cairoMonthRange(now)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(summaryPeriod({ from: '', to: '' }, now)).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
      state: 'ok',
      defaulted: true,
    });
    expect(cairoMonthRange(new Date('2028-02-10T10:00:00.000Z'))).toEqual({
      from: '2028-02-01',
      to: '2028-02-29',
    });
  });

  it('is the two dates, both days included, when both are set', () => {
    expect(summaryPeriod({ from: '2026-11-01', to: '2026-11-01' }, now)).toEqual({
      from: '2026-11-01',
      to: '2026-11-01',
      state: 'ok',
      defaulted: false,
    });
  });

  it('refuses one date alone, a period that ends before it starts, and one over the cap', () => {
    expect(summaryPeriod({ from: '2026-11-01', to: '' }, now).state).toBe('incomplete');
    expect(summaryPeriod({ from: '', to: '2026-11-01' }, now).state).toBe('incomplete');
    expect(summaryPeriod({ from: '2026-11-02', to: '2026-11-01' }, now).state).toBe('backwards');
    expect(FLEET_DRIVER_EXTRA_MAX_PERIOD_DAYS).toBe(366);
    // 2028 is a leap year: 2028-01-01 … 2028-12-31 is 366 days, one more is too many.
    expect(summaryPeriod({ from: '2028-01-01', to: '2028-12-31' }, now).state).toBe('ok');
    expect(summaryPeriod({ from: '2027-12-31', to: '2028-12-31' }, now).state).toBe('tooLong');
  });

  it('reads a hand-edited date in the address bar as no date', () => {
    expect(ymdParam('2026-11-01')).toBe('2026-11-01');
    expect(ymdParam('2026-13-01')).toBe('');
    expect(ymdParam('yesterday')).toBe('');
    expect(ymdParam(null)).toBe('');
  });

  it('reads a real day the server would refuse as no date — never a 400 that empties the board', () => {
    // `isYmd` passes the first three; the list's own schema does not, so they would be a 400.
    for (const raw of ['0202-12-08', '0999-12-31', '9999-12-31']) {
      expect(ListFleetDriverExtrasQuerySchema.safeParse({ from: raw }).success, raw).toBe(false);
      expect(ymdParam(raw), raw).toBe('');
    }
    // The first and last years it takes, it keeps — and the server takes them too.
    for (const raw of ['1000-01-01', '9998-12-31']) {
      expect(ListFleetDriverExtrasQuerySchema.safeParse({ from: raw }).success, raw).toBe(true);
      expect(ymdParam(raw), raw).toBe(raw);
    }
  });
});

describe('the record form', () => {
  const record: FleetDriverExtraDto = {
    id: 'x1',
    employeeId: DRIVER_A,
    date: '2026-11-05T00:00:00.000Z',
    dutyId: ATM,
    notes: null,
    version: 3,
    createdAt: '2026-11-05T08:00:00.000Z',
    updatedAt: '2026-11-05T08:00:00.000Z',
  };

  it('opens a new record on Cairo’s today, and an edit on the record’s own day', () => {
    expect(driverExtraForm(null, new Date('2026-11-30T23:30:00.000Z'))).toEqual({
      employeeId: '',
      date: '2026-12-01',
      dutyId: '',
      notes: '',
    });
    expect(driverExtraForm(record, new Date()).date).toBe('2026-11-05');
  });

  it('sends nothing an edit did not change — the duty least of all', () => {
    expect(driverExtraChanges(record, driverExtraForm(record, new Date()))).toEqual({});
    expect(
      driverExtraChanges(record, { ...driverExtraForm(record, new Date()), notes: '   ' }),
      'an empty box is the null the record already holds',
    ).toEqual({});
  });

  it('sends each changed field, the driver included', () => {
    const changed = driverExtraChanges(record, {
      employeeId: DRIVER_B,
      date: '2026-11-06',
      dutyId: STANDBY,
      notes: ' بديل ',
    });
    expect(changed).toEqual({
      employeeId: DRIVER_B,
      date: new Date('2026-11-06'),
      dutyId: STANDBY,
      notes: 'بديل',
    });
    expect(
      driverExtraChanges(record, { ...driverExtraForm(record, new Date()), date: '2026-11-07' }),
    ).toEqual({ date: new Date('2026-11-07') });
  });
});

describe('the one-a-day refusal', () => {
  it('is the 409 of a duplicate, not a stale version or any other failure', () => {
    expect(isDuplicateExtraDay(new ApiError('DUPLICATE', 'dup', 409))).toBe(true);
    // A code the contracts do not have is not this refusal, whatever its status.
    expect(isDuplicateExtraDay(new ApiError('CONFLICT', 'dup', 409))).toBe(false);
    expect(isDuplicateExtraDay(new ApiError('STALE_DOCUMENT', 'stale', 409))).toBe(false);
    expect(isDuplicateExtraDay(new ApiError('VALIDATION_FAILED', 'bad', 400))).toBe(false);
    expect(isDuplicateExtraDay(new Error('network'))).toBe(false);
  });
});
