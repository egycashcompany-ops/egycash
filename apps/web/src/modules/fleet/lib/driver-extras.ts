// «إضافي السائقين» — what the screen decides without React: what an edit sends, whether a refused
// save is the one-a-day rule, which period «ملخص الفترة» covers, how a driver is named on the two
// workbooks and the delete dialog, and the rows of both workbooks.
//
// The workbook is built here, as data, so the one thing the owner asked the export for — each
// driver and HOW MANY extra shifts he had in the period — is proven by a test rather than by
// opening a file.
import {
  ErrorCodes,
  FLEET_DRIVER_EXTRA_MAX_PERIOD_DAYS,
  cairoYmd,
  daysBetweenYmd,
  isFleetDriverExtraYmd,
  type FleetDriverExtraDto,
  type FleetDriverExtraSummaryDto,
  type UpdateFleetDriverExtra,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { ymd } from '../components/FuelCardBoard';
import { type XlsxCell } from './fleet-xlsx';

/** A driver as the roster names him — all a sheet or the delete dialog reads of him. */
export interface ExtraPerson {
  code: string;
  fullNameAr: string;
}

/** Today's roster by employee id — the one the table's own cells read. */
export type ExtraPeople = ReadonlyMap<string, ExtraPerson>;

/**
 * The roster's entry for a driver when it NAMES him — `DriverCell`'s test: a person whose name is
 * empty is drawn as the id's tail, code and all left off, so he is no name here either.
 */
const namedPerson = (employeeId: string, people: ExtraPeople): ExtraPerson | undefined => {
  const person = people.get(employeeId);
  return person !== undefined && person.fullNameAr !== '' ? person : undefined;
};

/**
 * A driver's name on BOTH sheets — the list and «ملخص الفترة»: the roster's name when it has one,
 * else the last eight of the id, as `DriverCell` writes him on the screen. One rule, so the two
 * files and the table cannot come to different answers — and an empty name is never an empty
 * cell, which `fullNameAr ?? tail` left.
 */
export const driverNameOf = (employeeId: string, people: ExtraPeople): string =>
  namedPerson(employeeId, people)?.fullNameAr ?? employeeId.slice(-8);

/**
 * Who a record is about, on one line — the delete dialog's: «الاسم (الكود)» for a driver the
 * roster names, and the id's tail for one it does not, as `DriverCell` draws him (with no code,
 * since the screen shows none). A named driver without a code is his name alone.
 */
export const driverWho = (employeeId: string, people: ExtraPeople): string => {
  const person = namedPerson(employeeId, people);
  if (person === undefined) return employeeId.slice(-8);
  return person.code === '' ? person.fullNameAr : `${person.fullNameAr} (${person.code})`;
};

/** «التمام»'s name as the table writes it: the catalog's, or the id's tail it cannot name. */
export const dutyNameOf = (dutyId: string, dutyNames: ReadonlyMap<string, string>): string =>
  dutyNames.get(dutyId) ?? dutyId.slice(-8);

/**
 * One line of the list's workbook: the day, the code, the driver, «التمام», the notes — the
 * table's own words, the driver by `driverNameOf`.
 */
export const driverExtraListRow = (
  row: FleetDriverExtraDto,
  people: ExtraPeople,
  dutyNames: ReadonlyMap<string, string>,
): XlsxCell[] => [
  ymd(row.date),
  people.get(row.employeeId)?.code ?? '',
  driverNameOf(row.employeeId, people),
  dutyNameOf(row.dutyId, dutyNames),
  row.notes ?? '',
];

/**
 * The server's answer to a second extra shift for the same driver on the same day (owner,
 * 2026-12-08: at most one a day): the unique index's 409 `DUPLICATE`, the one duplicate this
 * collection can raise. A stale version is also a 409, but a different fact — `STALE_DOCUMENT` —
 * and keeps the usual message.
 */
export const isDuplicateExtraDay = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 409 && error.code === ErrorCodes.DUPLICATE;

/** What the record form holds — the day as `YYYY-MM-DD`, the notes as typed. */
export interface DriverExtraForm {
  employeeId: string;
  date: string;
  dutyId: string;
  notes: string;
}

/** The form for a record — or, for a new one, nobody yet on TODAY, Cairo's today. */
export const driverExtraForm = (
  record: FleetDriverExtraDto | null,
  now: Date,
): DriverExtraForm => ({
  employeeId: record?.employeeId ?? '',
  date: record === null ? cairoYmd(now) : record.date.slice(0, 10),
  dutyId: record?.dutyId ?? '',
  notes: record?.notes ?? '',
});

/** The notes as sent: trimmed, and an empty box is no note at all. */
export const extraNotes = (text: string): string | null =>
  text.trim() === '' ? null : text.trim();

/**
 * What an edit sends besides its version — the fields that differ from the record as it was read,
 * and nothing else. The duty above all: a record whose duty was archived since keeps it, and
 * resending that id would be refused as inactive although the reader never touched it.
 */
export const driverExtraChanges = (
  record: FleetDriverExtraDto,
  form: DriverExtraForm,
): Omit<UpdateFleetDriverExtra, 'version'> => ({
  ...(form.employeeId !== record.employeeId ? { employeeId: form.employeeId } : {}),
  ...(form.date !== record.date.slice(0, 10) ? { date: new Date(form.date) } : {}),
  ...(form.dutyId !== record.dutyId ? { dutyId: form.dutyId } : {}),
  ...(extraNotes(form.notes) !== record.notes ? { notes: extraNotes(form.notes) } : {}),
});

/**
 * A `YYYY-MM-DD` from the address bar, or '' — a hand-edited value is no filter, not a 400. The
 * server's own test (`isFleetDriverExtraYmd`), not `isYmd` alone: that passes `0202-12-08` — a
 * hand-edited link, or a year typed into the box and left at «202» — which the server refuses,
 * and a refused list hides the table and both exports, on every visit the filter is remembered.
 */
export const ymdParam = (raw: string | null): string =>
  raw !== null && isFleetDriverExtraYmd(raw) ? raw : '';

export interface ExtraPeriod {
  from: string;
  to: string;
}

/**
 * The CAIRO month `now` falls in, first and last day. Cairo's, not UTC's: just after midnight on
 * the first of the month the UTC calendar is still on the month before, and the summary a
 * dispatcher takes then is of the month that has just begun.
 */
export const cairoMonthRange = (now: Date): ExtraPeriod => {
  const today = cairoYmd(now);
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  // Day 0 of the next month is the last day of this one.
  const last = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  return { from: `${today.slice(0, 7)}-01`, to: last };
};

export type SummaryPeriod =
  | (ExtraPeriod & { state: 'ok'; defaulted: boolean })
  | { state: 'incomplete' | 'backwards' | 'tooLong' };

/**
 * The period «ملخص الفترة» covers, from the screen's two date boxes.
 *
 * Neither box set: the current month — a summary is always OF a period, and the month is the one
 * a dispatcher is asked about. Both set: those days, inclusive, if the server would take them
 * (`to` not before `from`, at most `FLEET_DRIVER_EXTRA_MAX_PERIOD_DAYS`). ONE box alone is not
 * filled in from the other or from today: the list under it already answers "from the 1st, on",
 * and a summary that quietly stopped somewhere would answer a different question.
 */
export const summaryPeriod = (filter: ExtraPeriod, now: Date): SummaryPeriod => {
  if (filter.from === '' && filter.to === '') {
    return { ...cairoMonthRange(now), state: 'ok', defaulted: true };
  }
  if (filter.from === '' || filter.to === '') return { state: 'incomplete' };
  const span = daysBetweenYmd(filter.from, filter.to);
  if (span < 0) return { state: 'backwards' };
  if (span + 1 > FLEET_DRIVER_EXTRA_MAX_PERIOD_DAYS) return { state: 'tooLong' };
  return { from: filter.from, to: filter.to, state: 'ok', defaulted: false };
};

export interface SummarySheetInput {
  summary: FleetDriverExtraSummaryDto;
  /** «التمام» items in the catalog's own order, archived ones too, each with its shown name. */
  duties: readonly { id: string; name: string }[];
  /** The drivers' roster the table's cells read (today's): the sheet names whom the screen names. */
  people: ExtraPeople;
  labels: { code: string; driver: string; count: string; totals: string };
}

export interface SummarySheet {
  header: string[];
  rows: XlsxCell[][];
  totals: XlsxCell[];
}

/**
 * The export the owner asked for — the drivers' names, each with the number of extra shifts in the
 * period: one line per driver (the code, the name, how many under each «التمام», how many in all)
 * and the totals line under it.
 *
 * A column for each «التمام» the period HAS, in the order the catalog keeps, so a duty nobody
 * worked is not a column of zeros. A duty the catalog cannot name (it cannot be read) keeps its
 * column under the id's tail rather than folding into another one. The counts are numbers, so
 * the sheet sums them; a driver the roster cannot name is the id's tail, as the table writes him.
 * The drivers stay in the server's order — the most extra shifts first.
 */
export const driverExtraSummarySheet = (input: SummarySheetInput): SummarySheet => {
  const present = new Set<string>();
  for (const row of input.summary.rows) {
    for (const duty of row.byDuty) if (duty.count > 0) present.add(duty.dutyId);
  }
  const known = input.duties.filter((duty) => present.has(duty.id));
  const named = new Set(known.map((duty) => duty.id));
  const columns = [
    ...known,
    ...[...present].filter((id) => !named.has(id)).map((id) => ({ id, name: id.slice(-8) })),
  ];

  const rows = input.summary.rows.map((row): XlsxCell[] => {
    const byDuty = new Map(row.byDuty.map((duty) => [duty.dutyId, duty.count]));
    return [
      input.people.get(row.employeeId)?.code ?? '',
      driverNameOf(row.employeeId, input.people),
      ...columns.map((duty) => byDuty.get(duty.id) ?? 0),
      row.count,
    ];
  });
  const dutyTotals = columns.map((duty) =>
    input.summary.rows.reduce(
      (sum, row) => sum + (row.byDuty.find((entry) => entry.dutyId === duty.id)?.count ?? 0),
      0,
    ),
  );
  return {
    header: [
      input.labels.code,
      input.labels.driver,
      ...columns.map((duty) => duty.name),
      input.labels.count,
    ],
    rows,
    totals: ['', input.labels.totals, ...dutyTotals, input.summary.total],
  };
};
