// «الطاقم الثابت للصراف الآلي» — the standing page's rows as the board's body edits them, and what
// «حفظ» sends (docs/12-planning/atm-crew-board.md §22.8.1, §22.8.3). The page is the board's body
// over these rows (SC-26), so every rule of the board holds by the same functions (SC-21).
//
// THE OWNER: «/atm/crew-board عاوز اعمل منها الطاقم الثابت برضو», «لا عاوزها زى الحركه كدا» — a
// page of its own, like Fleet's; «صباحي ومسائي» — each van's main row and, after «+», its evening
// row; «كل حاجة في الصف» and «يحفظ اللون كمان» — every field of the row, its colour included.
//
// EVERY ROW HAS A VAN, AND IS A LISTED VAN'S. Every active ATM van of the branch is on the page (SC-4):
// its standing main row, then its standing evening row — with neither, a blank «صباحي» one. `onRoster` is
// TRUE on every row — the shared `PlanRow`'s field, kept and not renamed (cash transfer's code reads
// it): the page lists every van by itself, as Fleet's roster lists a roster van on the board, so the
// board's rules decide as for a roster van — the bin empties a van's only row and deletes one of its two,
// a blank «صباحي» row is not content, «+» asks no workshop, and no off-roster mark is drawn. No row
// carries a pair token (SC-2) and no drivers (a day's fact). The one row that is no listed van's is
// a row the desk changed whose van Fleet then took off the page (the rebase keeps it): it is sent
// without its saved id (`toAtmStandingPlan`) and the bin takes it off the page (`discardStandingRow`).
import {
  canonicalCrewRowColour,
  type AtmStandingCrewDto,
  type AtmStandingRowDto,
  type SaveAtmStandingCrew,
  type SaveAtmStandingRow,
} from '@ecms/contracts';
import {
  atmEveningKey,
  atmMainKey,
  atmSentRows,
  discardAtmRow,
  type AtmPlanRow,
} from './atm-crew-plan';

/** A standing row's crew and own fields, as the body edits them, from a saved one (or none). */
const contentOf = (
  saved: AtmStandingRowDto | null,
): Pick<
  AtmPlanRow,
  | 'slots'
  | 'direction'
  | 'plannedTime'
  | 'shiftTypeId'
  | 'rowColour'
  | 'notes'
  | 'shift'
  | 'sectorId'
  | 'pairToken'
> => ({
  slots: {
    captain: saved?.leaderEmployeeId == null ? [] : [saved.leaderEmployeeId],
    specialist1: saved?.specialist1EmployeeId == null ? [] : [saved.specialist1EmployeeId],
    specialist2: saved?.specialist2EmployeeId == null ? [] : [saved.specialist2EmployeeId],
  },
  direction: saved?.direction ?? null,
  plannedTime: saved?.plannedTime ?? null,
  shiftTypeId: saved?.shiftTypeId ?? null,
  // ST-colour «يحفظ اللون كمان»: read as the board reads a day row's (a stored 'none' is none).
  rowColour: canonicalCrewRowColour(saved?.rowColour ?? null),
  // A2 «الملاحظات هنشيلها»: none on ATM.
  notes: null,
  shift: saved?.shift ?? 'morning',
  sectorId: saved?.sectorId ?? null,
  pairToken: null,
});

/**
 * The page as the server answered → the rows the body edits, as the board's (`toAtmRows`): each van's
 * standing main row, then its standing evening row — a van with neither, a blank «صباحي» row; one
 * whose evening row alone is saved, that row alone — in Fleet's vehicle-code order (the answer's). No
 * answer yet → no rows.
 */
export const toAtmStandingRows = (dto: AtmStandingCrewDto | undefined): AtmPlanRow[] => {
  if (dto === undefined) return [];
  const rows: AtmPlanRow[] = [];
  for (const van of dto.vans) {
    const facts = {
      vehicleId: van.vehicleId,
      vehicleCode: van.vehicleCode,
      onRoster: true,
      drivers: [],
      uncoded: van.uncoded,
      isAtmVan: true,
      shipments: 0,
    };
    if (van.main !== null || van.evening === null) {
      rows.push({
        key: atmMainKey(van.vehicleId),
        ...facts,
        crewId: van.main?.id ?? null,
        ...contentOf(van.main),
      });
    }
    if (van.evening !== null) {
      rows.push({
        key: atmEveningKey(van.vehicleId),
        ...facts,
        crewId: van.evening.id,
        ...contentOf(van.evening),
      });
    }
  }
  return rows;
};

/**
 * What «حفظ» sends (`SaveAtmStandingCrewSchema`, §22.8.3): the whole page of the crew it answered
 * (`ordinal`, §26: the page's own word for itself, never the address's) on the branch — the rows
 * `atmSentRows` answers (every row that is content, in the drawn order), each without its pair token
 * — with the page's `version` and its `filedAs` sent back exactly as it answered them, the vans it
 * drew (`vehicleIds`: the server tells by them a van that joined since the read holding standing
 * rows, SC-4; code review of §22) and the stamp of their rows (`rowsStamp`: the server tells by it
 * a drawn van's rows another page wrote while Fleet had the van there; second code review of §22).
 * `keys[i]` is the row `rows[i]` came from, for a refusal. Every row of this page has a van: one
 * without throws.
 *
 * A row on a van the page no longer lists goes WITHOUT its saved id (code review of §22): a row the
 * desk changed, whose van Fleet took off the page since (the rebase keeps a changed row). Its saved
 * row is no longer this page's to name — named, every save would be 409 stale (§22.7.3 step 2) —
 * so it is sent as a new row, and the server refuses the van in its own words on that row
 * (`NOT_ACTIVE`, `NOT_ATM`, `OTHER_BRANCH`), as the board refuses a projected row's van.
 */
export const toAtmStandingPlan = (
  branchId: string,
  answered: Pick<AtmStandingCrewDto, 'ordinal' | 'version' | 'filedAs' | 'vans' | 'rowsStamp'>,
  rows: readonly AtmPlanRow[],
): { body: SaveAtmStandingCrew; keys: string[] } => {
  const sent = atmSentRows(rows);
  const vehicleIds = answered.vans.map((van) => van.vehicleId);
  const listed = new Set(vehicleIds);
  return {
    body: {
      branchId,
      ordinal: answered.ordinal,
      version: answered.version,
      filedAs: [...answered.filedAs],
      vehicleIds,
      rowsStamp: answered.rowsStamp,
      rows: sent.rows.map(({ pairToken: _none, vehicleId, id, ...row }): SaveAtmStandingRow => {
        if (vehicleId === null || vehicleId === undefined) {
          throw new Error('A standing row has its van');
        }
        return { ...(id === undefined || !listed.has(vehicleId) ? {} : { id }), ...row, vehicleId };
      }),
    },
    keys: sent.keys,
  };
};

/**
 * The bin on this page (§22.8.2, §22.8.3): the board's (`discardAtmRow`) over `rows`, the draft,
 * with `listed` the rows of the answer it stands on. A listed van's only row is emptied — its saved
 * row deleted by the save — and one of its two goes. A row on a van the answer no longer lists — a
 * row the desk changed whose van Fleet then took off the page; the rebase keeps a changed row — is
 * no listed van's: it is binned as the board bins an off-roster van's row, so it leaves the page, a
 * main row with its van's evening row. Emptied instead (second code review of §22), it stayed on the
 * page as a blank row nothing could save away, and when Fleet brought the van back the re-read gave
 * it the van's saved id: sent blank, it deleted the van's standing row unseen (SC-4). Gone, the van
 * arrives with its rows on the next answer that lists it.
 */
export const discardStandingRow = (
  rows: readonly AtmPlanRow[],
  listed: readonly AtmPlanRow[],
  key: string,
): readonly AtmPlanRow[] =>
  discardAtmRow(
    rows.map((row) => (row.key === key ? asStandingBinRow(row, listed) : row)),
    key,
  );

/**
 * A row as this page's bin reads it (`discardStandingRow`), for its words and «تراجع»'s: a row on a
 * van `listed` no longer lists reads as off the roster; any other row as it is.
 */
export const asStandingBinRow = (row: AtmPlanRow, listed: readonly AtmPlanRow[]): AtmPlanRow =>
  row.vehicleId === null || listed.some((other) => other.vehicleId === row.vehicleId)
    ? row
    : { ...row, onRoster: false };
