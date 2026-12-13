// «لوحة تشغيلة الصراف الآلي» — «Excel» (docs/12-planning/atm-crew-board.md §10.12, DA-15, §12.7): the
// ten columns, no notes, «الوردية»'s values, «—» for a person the list no longer names. Invented data.
import { describe, expect, it } from 'vitest';
import { translate } from '../../../platform/localization/i18n';
import { vehiclelessAtmRow, type AtmPlanRow } from './atm-crew-plan';
import { atmCrewExportHeader, atmCrewSheet } from './atm-crew-export';

const t = (key: string, params?: Record<string, string | number>): string =>
  translate('ar', key, params);

const named = new Map([['e6000000000000000000a001', 'قائد تجريبي']]);
const memberOf = (id: string) => {
  const name = named.get(id);
  return name === undefined ? undefined : ({ fullNameAr: name } as never);
};

const rows: AtmPlanRow[] = [
  {
    ...vehiclelessAtmRow(1),
    key: 'van:v1',
    vehicleId: 'v6000000000000000000a001',
    vehicleCode: 'ATM-T61',
    onRoster: true,
    isAtmVan: true,
    shift: 'both',
    sectorId: 'z6000000000000000000a001',
    direction: 'منطقة تجريبية',
    plannedTime: '08:30',
    shiftTypeId: 't6000000000000000000a001',
    slots: {
      captain: ['e6000000000000000000a001'],
      specialist1: ['e6000000000000000000a099'],
      specialist2: [],
    },
  },
  { ...vehiclelessAtmRow(2), shift: 'evening' },
];

describe('atmCrewSheet', () => {
  it('has the ten columns: «م», the van, «الوردية», the three slots, the sector, direction, time, type', () => {
    const sheet = atmCrewSheet(
      t,
      rows,
      memberOf,
      () => 'نوع تجريبي',
      () => 'قطاع تجريبي',
    );
    expect(sheet.serialHeader).toBe('م');
    expect(sheet.header).toEqual([
      'السيارة',
      'الوردية',
      'القائد',
      'أخصائي 1',
      'أخصائي 2',
      'القطاع',
      'الاتجاه',
      'التوقيت',
      'النوع',
    ]);
    expect(atmCrewExportHeader(t)).toEqual(sheet.header);
    expect(sheet.header).not.toContain(t('operations.crewPlan.columns.notes'));
  });

  it('writes each row: the shift in words, a person the list no longer names «—», no notes', () => {
    const sheet = atmCrewSheet(
      t,
      rows,
      memberOf,
      () => 'نوع تجريبي',
      () => 'قطاع تجريبي',
    );
    expect(sheet.rows[0]).toEqual([
      'ATM-T61',
      'صباحي ومسائي',
      'قائد تجريبي',
      '—',
      '',
      'قطاع تجريبي',
      'منطقة تجريبية',
      '08:30',
      'نوع تجريبي',
    ]);
    expect(sheet.rows[1]?.slice(0, 2)).toEqual([t('operations.crewPlan.noVehicle'), 'مسائي']);
    expect(sheet.rows[1]?.slice(5)).toEqual(['', '', '', '']);
  });

  // §22 S14.5 / S14.6 (SC-19): a projected day's sheet says under the table that it is not a saved
  // day; the standing page's sheet is named «الطاقم الثابت».
  it('with neither option, the sheet is as before: named for the board, nothing under the table', () => {
    const sheet = atmCrewSheet(
      t,
      rows,
      memberOf,
      () => '',
      () => '',
    );
    expect(sheet.name).toBe(t('atm.crew.title'));
    expect(sheet.trailer).toBeUndefined();
    expect(
      atmCrewSheet(
        t,
        rows,
        memberOf,
        () => '',
        () => '',
        {},
      ),
    ).toEqual(sheet);
    expect(
      atmCrewSheet(
        t,
        rows,
        memberOf,
        () => '',
        () => '',
        { trailer: null },
      ),
    ).toEqual(sheet);
  });

  it('a sheet given a trailer ends with that line, under the table', () => {
    const hint = t('atm.crew.standing.markHint');
    const sheet = atmCrewSheet(
      t,
      rows,
      memberOf,
      () => '',
      () => '',
      { trailer: hint },
    );
    expect(sheet.trailer).toEqual([[hint]]);
    expect(sheet.rows).toHaveLength(2);
    expect(sheet.name).toBe(t('atm.crew.title'));
  });

  it('a sheet given a name is named so', () => {
    const sheet = atmCrewSheet(
      t,
      rows,
      memberOf,
      () => '',
      () => '',
      { name: 'الطاقم الثابت' },
    );
    expect(sheet.name).toBe('الطاقم الثابت');
    expect(sheet.trailer).toBeUndefined();
  });
});
