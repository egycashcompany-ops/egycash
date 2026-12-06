// «لوحة تشغيلة الصراف الآلي» — «Excel» (docs/12-planning/atm-crew-board.md §10.12): one sheet, the
// table's columns in the table's order and «الوردية» after the van (DA-15 — on paper a van's two rows
// are otherwise the same: the night tone does not export). No «ملاحظات» (A2). Exactly what is shown:
// the rows the filters leave, in the drawn order, from the draft. The file name does not name the
// branch (G-6).
import { type OperationsCrewMemberDto } from '@ecms/contracts';
import { type XlsxSheet } from '../../../shared/lib/xlsx-writer';
import { CREW_SLOTS } from '../../operations/lib/crew-plan';
import { sheetVanName, type Translate } from '../../operations/lib/crew-plan-export';
import { type AtmPlanRow } from './atm-crew-plan';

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
 */
export const atmCrewSheet = (
  t: Translate,
  rows: readonly AtmPlanRow[],
  memberOf: (employeeId: string) => Pick<OperationsCrewMemberDto, 'fullNameAr'> | undefined,
  typeName: (shiftTypeId: string) => string,
  sectorName: (sectorId: string) => string,
): XlsxSheet => ({
  name: t('atm.crew.title'),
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
});
