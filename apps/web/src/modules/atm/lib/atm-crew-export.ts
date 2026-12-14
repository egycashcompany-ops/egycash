// «لوحة تشغيلة الصراف الآلي» — «Excel» (docs/12-planning/atm-crew-board.md §10.12): one sheet, the
// table's columns in the table's order and «الوردية» after the van (DA-15 — on paper a van's two rows
// are otherwise the same: a row's colour does not export). No «ملاحظات» (A2). Exactly what is shown:
// the rows the filters leave, in the drawn order, from the draft. The file name does not name the
// branch (G-6).
import { type OperationsCrewMemberDto } from '@ecms/contracts';
import { type XlsxSheet } from '../../../shared/lib/xlsx-writer';
import { CREW_SLOTS } from '../../operations/lib/crew-plan';
import { sheetVanName, type Translate } from '../../operations/lib/crew-plan-export';
import { type AtmPlanRow } from './atm-crew-plan';
import { withLatinFigures } from '../../../shared/lib/format';

/** The sheet's columns, after «م». */
export const atmCrewExportHeader = (t: Translate): string[] => [
  t('atm.crew.columns.vehicle'),
  t('atm.crew.columns.shift'),
  t('atm.crew.columns.leader'),
  t('atm.crew.columns.specialist1'),
  t('atm.crew.columns.specialist2'),
  t('atm.crew.columns.sector'),
  t('atm.crew.columns.direction'),
  t('atm.crew.columns.time'),
  t('atm.crew.columns.type'),
];

/**
 * The rows as the sheet holds them: a person the list no longer names reads «—»; a sector and a type
 * by their names (an archived one too), blank when the row has none; a van with no code by its plate,
 * as the CIT board's sheet names it (`sheetVanName`).
 *
 * §22 (SC-19) — `options.name`: the sheet's name (the board's title when none: «الطاقم الثابت» on the
 * standing page); `options.trailer`: one line under the table (none when null or absent) — a day that
 * shows the standing crew says so there, so its sheet does not pass as a saved plan.
 */
export const atmCrewSheet = (
  t: Translate,
  rows: readonly AtmPlanRow[],
  memberOf: (employeeId: string) => Pick<OperationsCrewMemberDto, 'fullNameAr'> | undefined,
  typeName: (shiftTypeId: string) => string,
  sectorName: (sectorId: string) => string,
  options: { name?: string; trailer?: string | null } = {},
): XlsxSheet =>
  // A file is Latin for everyone, whoever downloads it (`withLatinFigures`).
  withLatinFigures(() => ({
    name: options.name ?? t('atm.crew.title'),
    ...(options.trailer == null ? {} : { trailer: [[options.trailer]] }),
    serialHeader: t('operations.reportBoard.serial'),
    header: atmCrewExportHeader(t),
    rows: rows.map((row) => [
      sheetVanName(t, row) ?? t('operations.crewPlan.noVehicle'),
      t(`atm.crew.shift.${row.shift}`),
      ...CREW_SLOTS.map((slot) =>
        row.slots[slot].map((id) => memberOf(id)?.fullNameAr ?? '—').join(' / '),
      ),
      row.sectorId === null ? '' : sectorName(row.sectorId),
      row.direction ?? '',
      row.plannedTime ?? '',
      row.shiftTypeId === null ? '' : typeName(row.shiftTypeId),
    ]),
  }));
