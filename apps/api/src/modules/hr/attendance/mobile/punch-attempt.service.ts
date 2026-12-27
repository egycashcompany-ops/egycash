// HR's review of refused phone punches (D13) — «محاولات الحضور المرفوضة».
//
// Read-only: an attempt is written by the punch that was refused and removed by nothing but its
// retention. Reach follows the person (the employee's branch), newest first. What the page shows
// of the phone's report is bounded on purpose: the position, the closest area and how far outside
// it was, the phone's label and the address it came from — the key id and the full user-agent stay
// in the row as evidence, not on a list.
//
// THE SUMMARY BY AREA counts people, each at one distance (`attemptsByArea`), and decides nothing: it
// puts the areas whose people were refused near the edge first, and whoever draws them judges.
import {
  REFUSED_FAR_METERS,
  REFUSED_NEAR_METERS,
  type ListRefusedPunchAttemptsQuery,
  type Locale,
  type MobileDeviceEmployeeRef,
  type Paginated,
  type RefusedAttemptsByAreaDto,
  type RefusedAttemptsByAreaQuery,
  type RefusedPunchAttemptDto,
} from '@ecms/contracts';
import { type AuthContext, type ScopeSelector } from '../../../../shared/types';
import { attendanceAreaRepository, type PresentArea } from './attendance-area.repository';
import { employeeRefsOf, unknownEmployeeRef } from './mobile-labels';
import { type PunchAttemptDoc } from './punch-attempt.model';
import { punchAttemptRepository, type AreaRefusalsOfPerson } from './punch-attempt.repository';

export const toRefusedPunchAttemptDto = (
  doc: PunchAttemptDoc,
  employee: MobileDeviceEmployeeRef,
): RefusedPunchAttemptDto => ({
  id: String(doc._id),
  at: doc.at.toISOString(),
  employee,
  kind: doc.kind,
  reason: doc.reason,
  position:
    doc.position === null
      ? null
      : {
          lat: doc.position.lat,
          lng: doc.position.lng,
          accuracyMeters: doc.position.accuracyMeters,
        },
  nearestArea:
    doc.nearestArea === null
      ? null
      : {
          id: String(doc.nearestArea.id),
          name: doc.nearestArea.name,
          distanceMeters: doc.nearestArea.distanceMeters,
        },
  deviceLabel: doc.deviceLabel,
  ip: doc.ip,
});

/** The middle value, the lower of the two middle ones when they are two; null for none. */
const middleOf = (values: readonly (number | null)[]): number | null => {
  const sorted = values.filter((v): v is number => v !== null).sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? null;
};

/** Fewer people than this near one area is chance, not an outline. */
const SEVERAL = 3;

/** One person at one distance and one accuracy: the middle of the days given. */
const standing = (firsts: AreaRefusalsOfPerson['firsts']) => ({
  distance: middleOf(firsts.map((first) => first.distanceMeters)),
  accuracy: middleOf(firsts.map((first) => first.accuracyMeters)),
});

/**
 * Is the outline, AS IT STANDS, perhaps tighter than the place? Asked of the attempts made since the
 * area last changed: the ones before were measured against another outline, and an area HR has just
 * widened must not go on asking to be widened. Several people near it, at least half of those
 * refused there, and farther than their own phones' error — which would explain them otherwise.
 */
const looksTight = (people: readonly AreaRefusalsOfPerson[], area: PresentArea): boolean => {
  if (area.state !== 'active') return false;
  const stood = people
    .map((person) => standing(person.firsts.filter((first) => first.at > area.changedAt)))
    .filter((person) => person.distance !== null);
  const near = stood.filter((person) => (person.distance ?? 0) <= REFUSED_NEAR_METERS);
  return (
    near.length >= SEVERAL &&
    near.length * 2 >= stood.length &&
    (middleOf(near.map((person) => person.distance)) ?? 0) >
      (middleOf(near.map((person) => person.accuracy)) ?? 0)
  );
};

/**
 * One row an area: how many people it turned down, and how far from it they stood. Each person
 * counts once for an area, at the middle of their days' first attempts, so one morning's press from
 * the bus does not move somebody who is refused forty metres from the door every day. `present` is
 * the areas as they are now; an attempt keeps the name of its own day.
 *
 * Ordered by the people refused NEAR the area: they are what an outline drawn too tight looks like,
 * and the total alone would put a busy, well-drawn site first.
 */
export const attemptsByArea = (
  rows: readonly AreaRefusalsOfPerson[],
  present: ReadonlyMap<string, PresentArea>,
): RefusedAttemptsByAreaDto[] => {
  const areas = new Map<string | null, AreaRefusalsOfPerson[]>();
  for (const row of rows) {
    const id = row.areaId === null ? null : String(row.areaId);
    const people = areas.get(id);
    if (people === undefined) areas.set(id, [row]);
    else people.push(row);
  }
  return [...areas]
    .map(([id, people]): RefusedAttemptsByAreaDto => {
      const stood = people.map((person) => standing(person.firsts));
      const distances = stood
        .map((person) => person.distance)
        .filter((distance): distance is number => distance !== null);
      const now = id === null ? undefined : present.get(id);
      const stored = people.find((person) => person.areaName !== null)?.areaName ?? '';
      return {
        area:
          id === null
            ? null
            : {
                id,
                name: now?.name ?? stored,
                state: now?.state ?? 'removed',
                changedAt: now?.changedAt.toISOString() ?? null,
              },
        attempts: people.reduce((sum, person) => sum + person.attempts, 0),
        employees: people.length,
        byDistance: {
          near: distances.filter((d) => d <= REFUSED_NEAR_METERS).length,
          middle: distances.filter((d) => d > REFUSED_NEAR_METERS && d <= REFUSED_FAR_METERS)
            .length,
          far: distances.filter((d) => d > REFUSED_FAR_METERS).length,
        },
        typicalDistanceMeters: middleOf(distances),
        typicalAccuracyMeters: middleOf(stood.map((person) => person.accuracy)),
        tight: now !== undefined && looksTight(people, now),
      };
    })
    .sort(
      (a, b) =>
        b.byDistance.near - a.byDistance.near ||
        b.employees - a.employees ||
        (a.area?.name ?? '').localeCompare(b.area?.name ?? '', 'ar'),
    );
};

class PunchAttemptService {
  private async decorate(
    docs: readonly PunchAttemptDoc[],
    locale: Locale,
  ): Promise<RefusedPunchAttemptDto[]> {
    const employees = await employeeRefsOf(
      docs.map((doc) => String(doc.employeeId)),
      locale,
    );
    return docs.map((doc) =>
      toRefusedPunchAttemptDto(
        doc,
        employees.get(String(doc.employeeId)) ?? unknownEmployeeRef(String(doc.employeeId)),
      ),
    );
  }

  async list(
    ctx: AuthContext,
    query: ListRefusedPunchAttemptsQuery,
    scope: ScopeSelector,
  ): Promise<Paginated<RefusedPunchAttemptDto>> {
    const page = await punchAttemptRepository.listFiltered(query, scope);
    return { items: await this.decorate(page.items, ctx.locale), meta: page.meta };
  }

  /** Reach is the list's own: a branch reader's summary counts the people of their branch. */
  async byArea(
    query: RefusedAttemptsByAreaQuery,
    scope: ScopeSelector,
  ): Promise<RefusedAttemptsByAreaDto[]> {
    const rows = await punchAttemptRepository.outsideByAreaAndPerson(query, scope);
    const ids = rows.flatMap((row) => (row.areaId === null ? [] : [String(row.areaId)]));
    return attemptsByArea(rows, await attendanceAreaRepository.presentByIdsSystem(ids));
  }
}

export const punchAttemptService = new PunchAttemptService();
