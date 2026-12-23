// «تشغيلتي» — a crew member's own days (docs/12-planning/atm-crew-board.md §25).
//
// THE OWNER, 2026-12-23: the plan goes «للقادة والاخصائيين عشان هتظهر عندهم فى الموبايل». OWN BY
// CONSTRUCTION: the person is the login's own employee, read from the token; no request names one, so
// there is no permission to ask and no other person's day to reach. They read the rows that seat them
// and nothing else of the board — no phone, no code, no other van.
//
// A day not out yet (crew-release.service.ts) says only that it is coming, and when: never that the
// reader has a seat on it, nor that they have none — the desk may still move them.
//
// Days: today and tomorrow; and until 06:00 the rows of last night's «مسائي», still being worked.
import {
  ATM_CREW_RELEASE_NONE,
  ATM_CREW_SLOTS,
  ATM_CREW_SLOT_FIELD,
  MY_ATM_CREW_NIGHT_ENDS_HOUR,
  addDaysYmd,
  atmCrewReleaseAt,
  atmShiftCovers,
  atmVanSlotOf,
  cairoWallClockInstant,
  cairoYmd,
  uncodedOf,
  ymdToUtcDate,
  type LocalizedString,
  type MyAtmCrewDayDto,
  type MyAtmCrewDto,
  type MyAtmCrewRowDto,
} from '@ecms/contracts';
import { getDirectoryEmployees, getSelfDirectoryEmployee } from '../../../platform/directory';
import { readAtmCrewLists } from '../crew-lists/crew-lists.reads';
import { dutyRowsOn, vanFacts, vehicleTypeNames } from '../fleet-boundary';
import { type AtmCrewAssignmentDoc } from './crew-assignment.model';
import { atmCrewAssignmentRepository } from './crew-assignment.repository';
import { isOfAtmCrew } from './crew-people';
import { atmCrewReleaseService } from './crew-release.service';
import { atmCrewRowFacts } from './crew-snapshot';

/** A day of the reader's before its rows are put in words. */
interface Day extends Omit<MyAtmCrewDayDto, 'rows'> {
  rows: readonly AtmCrewAssignmentDoc[];
}

/** «صباحي» before «مسائي», as a day runs. */
const byShift = (a: AtmCrewAssignmentDoc, b: AtmCrewAssignmentDoc): number =>
  Number(atmVanSlotOf(a.shift) === 'evening') - Number(atmVanSlotOf(b.shift) === 'evening');

/** The rows as the reader sees them: every id in words, read once for all of them. */
const wordsOf = async (
  rows: readonly AtmCrewAssignmentDoc[],
  self: string,
): Promise<ReadonlyMap<string, MyAtmCrewRowDto>> => {
  if (rows.length === 0) return new Map();
  const facts = rows.map((row) => ({
    id: String(row._id),
    date: row.date,
    ...atmCrewRowFacts(row),
  }));
  const vanIds = [...new Set(facts.flatMap((row) => row.vehicleId ?? []))];
  const dates = [...new Set(facts.map((row) => row.date))];
  const [vans, typeNames, lists, duties] = await Promise.all([
    vanFacts(vanIds),
    vehicleTypeNames(),
    readAtmCrewLists(),
    Promise.all(dates.map((date) => dutyRowsOn(ymdToUtcDate(date)))),
  ]);
  const driversOn = new Map(
    dates.flatMap((date, at) =>
      (duties[at] ?? []).map((duty) => [`${date}|${duty.vehicleId}`, duty.driverEmployeeIds]),
    ),
  );
  const driversOf = (row: (typeof facts)[number]): readonly string[] =>
    driversOn.get(`${row.date}|${row.vehicleId ?? ''}`) ?? [];
  const names = await getDirectoryEmployees([
    ...new Set(
      facts.flatMap((row) => [
        ...ATM_CREW_SLOTS.flatMap((slot) => row[ATM_CREW_SLOT_FIELD[slot]] ?? []),
        ...driversOf(row),
      ]),
    ),
  ]);
  const nameOf = (id: string): string[] => {
    const name = names.get(id)?.fullNameAr;
    return name === undefined ? [] : [name];
  };
  const wordsFor = (
    docs: readonly { _id: unknown; name: string; nameEn?: string | null }[],
  ): ReadonlyMap<string, LocalizedString> =>
    new Map(docs.map((doc) => [String(doc._id), { ar: doc.name, en: doc.nameEn ?? doc.name }]));
  const sectors = wordsFor(lists.sectors);
  const types = wordsFor(lists.types);
  return new Map(
    facts.map((row) => {
      const car = row.vehicleId === null ? undefined : vans.get(row.vehicleId);
      return [
        row.id,
        {
          shift: row.shift,
          plannedTime: row.plannedTime,
          vehicle:
            car === undefined
              ? null
              : {
                  vehicleCode: car.code,
                  uncoded: uncodedOf(
                    { vehicleCode: car.code, plateNumber: car.plateNumber, typeId: car.typeId },
                    typeNames,
                  ),
                },
          sector: row.sectorId === null ? null : (sectors.get(row.sectorId) ?? null),
          direction: row.direction,
          type: row.shiftTypeId === null ? null : (types.get(row.shiftTypeId) ?? null),
          seats: ATM_CREW_SLOTS.flatMap((slot) => {
            const id = row[ATM_CREW_SLOT_FIELD[slot]];
            return id === null
              ? []
              : nameOf(id).map((fullNameAr) => ({ slot, fullNameAr, self: id === self }));
          }),
          drivers: driversOf(row).flatMap(nameOf),
        },
      ];
    }),
  );
};

class MyAtmCrewService {
  /** `GET /atm/my-crew` — the login's own days. */
  async mine(userId: string, now: Date = new Date()): Promise<MyAtmCrewDto> {
    const today = cairoYmd(now);
    const self = await getSelfDirectoryEmployee(userId);
    if (self === null || self.status === 'exited') return { today, days: [] };

    const yesterday = addDaysYmd(today, -1);
    const lastNight = now < cairoWallClockInstant(today, MY_ATM_CREW_NIGHT_ENDS_HOUR);
    const dates = [...(lastNight ? [yesterday] : []), today, addDaysYmd(today, 1)];
    const [rows, ofCrew] = await Promise.all([
      atmCrewAssignmentRepository.liveForPerson(self.employeeId, dates),
      isOfAtmCrew(self),
    ]);
    // Their own branch, for one of the ATM crew: whose day is awaited, and where a day without them is
    // said. A row on a day not out is nowhere in the answer, not even by making it another.
    const home = ofCrew && self.branchId !== null ? self.branchId.toLowerCase() : null;
    const branchIds = [
      ...new Set([...rows.map((row) => String(row.branchId)), ...(home === null ? [] : [home])]),
    ];
    if (branchIds.length === 0) return { today, days: [] };
    const [setting, heads] = await Promise.all([
      home === null ? ATM_CREW_RELEASE_NONE : atmCrewReleaseService.settingOf(home),
      atmCrewAssignmentRepository.dayHeads(branchIds, dates),
    ]);
    const isOut = (branchId: string, date: string): boolean =>
      heads.some(
        (head) =>
          String(head.branchId) === branchId && head.date === date && head.releasedAt != null,
      );

    const days = dates.flatMap((date): Day[] => {
      const out = rows
        .filter((row) => row.date === date && isOut(String(row.branchId), date))
        .sort(byShift);
      if (date === yesterday) {
        const night = out.filter((row) => atmShiftCovers(row.shift).includes('evening'));
        return night.length === 0 ? [] : [{ date, state: 'out', dueAt: null, rows: night }];
      }
      if (out.length > 0) return [{ date, state: 'out', dueAt: null, rows: out }];
      const dueAt = atmCrewReleaseAt(setting, date);
      // A branch that chose no time says nothing, of a day that went out before it stopped neither.
      if (home === null || dueAt === null) return [];
      return isOut(home, date)
        ? [{ date, state: 'off', dueAt: null, rows: [] }]
        : [{ date, state: 'waiting', dueAt: dueAt.toISOString(), rows: [] }];
    });
    const words = await wordsOf(
      days.flatMap((day) => [...day.rows]),
      self.employeeId,
    );
    return {
      today,
      days: days.map((day) => ({
        ...day,
        rows: day.rows.flatMap((row) => words.get(String(row._id)) ?? []),
      })),
    };
  }
}

export const myAtmCrewService = new MyAtmCrewService();
