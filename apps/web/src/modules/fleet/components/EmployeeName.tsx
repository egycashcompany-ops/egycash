// Resolves an employeeId to the person behind it, from FLEET's OWN people list.
//
// «انا عاوز اعرض السواقيين بتوع الحركه للناس اللى واخده موديول الحركه بس ... عشان يظهر لازم اخش
// اديله من الاتش ار صفحه الموظفون ف بيعرض ... كل المواظفين بتوع الشركه لا انا عاوز الحركه يظهر
// الناس بتاعت الحركه بس».
//
// This used to read HR's employee endpoint with HR's own `employee.view`, one request per cell.
// That grant is the whole HR directory: to let a dispatcher see who drove car 150 yesterday,
// somebody had to hand them «الموظفون» — and every employee in the company with it.
//
// Now it reads `/fleet/people`, which answers under the DRIVERS' own view grant and carries
// exactly Fleet's roster (see `FleetPersonDto`). Two things follow, and both are improvements:
// a Fleet-only reader needs no HR permission at all, and a board of a hundred rows costs ONE
// request instead of a hundred — the list is shared by every cell on the screen.
//
// A person NOT on Fleet's roster resolves to nothing, and every consumer degrades to a dash or to
// the raw id exactly as it did without `employee.view`. That is the right answer rather than a
// gap: Fleet shows drivers, and somebody who is not one has no business being named here.
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { type FleetPersonDto } from '@ecms/contracts';
import { useCan } from '../../../platform/rbac/Can';
import { useFleetPeople } from '../api/fleet-queries';
import { useDriverHoverCard } from './DriverHoverCard';
import { onlyInReach } from '../lib/reader-branches';
import { useReaderBranches } from '../lib/use-reader-branches';

/**
 * Fleet's people, by employee id — ONE query, however many cells ask.
 *
 * Gated on `fleetDriver.view` because that is what the endpoint authorizes: a reader without it
 * gets an empty map rather than a 403 on every row of every Fleet screen.
 */
/**
 * «السواقيين اللى موجودين او مشيوا من الشغل الاتنين مع بعض بس فى الشاشه دى بس» — a screen that
 * wraps itself in this reads the drivers who have LEFT as well, in every picker and every name it
 * renders. Only the violations screen does; everywhere else the list is who works here today.
 */
const IncludeExitedDrivers = createContext(false);

export const WithExitedDrivers = ({ children }: { children: ReactNode }): JSX.Element => (
  <IncludeExitedDrivers.Provider value={true}>{children}</IncludeExitedDrivers.Provider>
);

export const useFleetPeopleMap = (): Map<string, FleetPersonDto> => {
  const can = useCan();
  const includeExited = useContext(IncludeExitedDrivers);
  const { data } = useFleetPeople(can('fleetDriver.view'), includeExited);
  return useMemo(() => new Map((data ?? []).map((person) => [person.employeeId, person])), [data]);
};

/**
 * The people a driver PICKER offers: the roster of the reader's own branches — `fleetDriver.view`'s
 * reach, the top bar's branch folded in (fleet A5, A7). The NAME map above stays whole, so another
 * branch's driver on one of the reader's rows is still named, and a driver already picked keeps his
 * chip. The roster board (`DriverSlotPicker`) keeps its own pool.
 */
export const usePickableDrivers = (): FleetPersonDto[] => {
  const roster = useFleetPeopleMap();
  const reach = useReaderBranches('fleetDriver.view');
  return useMemo(() => onlyInReach(roster.values(), reach), [roster, reach]);
};

/**
 * The person behind a fleet row, READ-ONLY.
 *
 * FR-11 is about ownership, not visibility: Fleet may not store or write a person's HR facts, but
 * a fleet screen may still SHOW them. `undefined` when the caller may not read the roster, when
 * the list has not landed, or when the id is not one of Fleet's people — and every consumer
 * degrades to a dash rather than inventing a value.
 */
export const useEmployeeRecord = (employeeId: string): FleetPersonDto | undefined =>
  useFleetPeopleMap().get(employeeId);

export const useEmployeeName = (
  employeeId: string,
): { name: string | null; code: string | null } => {
  const person = useEmployeeRecord(employeeId);
  return { name: person?.fullNameAr ?? null, code: person?.code ?? null };
};

/**
 * A person by name with the code after it — and, hovered or reached with Tab, the driver card
 * (`DriverHoverCard`). `card={false}` inside a control that is itself the thing to press — an
 * option button — where a card and a tab stop of its own would be in the way.
 *
 * The gap sits on an element in the PAGE's direction and the code is isolated inside it. `ms-2`
 * on the left-to-right code itself resolved in the code's own direction — the left, which in
 * Arabic is the far side — so the name and the code touched on every Arabic screen that draws
 * this (the daily «تعديل» dialog, the driver form, the violations).
 */
export const EmployeeName = ({
  employeeId,
  card = true,
}: {
  employeeId: string;
  card?: boolean;
}): JSX.Element => {
  const person = useEmployeeRecord(employeeId);
  const hover = useDriverHoverCard(card && person !== undefined ? [person] : []);
  if (person === undefined) {
    return (
      <span className="font-figures text-xs text-slate-400" dir="ltr">
        {employeeId.slice(-8)}
      </span>
    );
  }
  return (
    <>
      <span {...hover.triggerProps}>
        {person.fullNameAr}
        <span className="ms-2 font-figures text-xs text-slate-500">
          <bdi dir="ltr">{person.code}</bdi>
        </span>
      </span>
      {hover.card}
    </>
  );
};

/**
 * A DRIVER cell on a fleet row: the person Fleet knows, or — where the row came from the old
 * books and HR has no employee for the spelling — the name as the book wrote it, kept as text.
 *
 * «عاوز يتحفظ كداتا زى ما يكون سواق كان موجود ومشى». The text name is set on such rows and on
 * nothing else, so a name here without an employee is exactly that case; it prints in the same
 * place, muted, with a title saying where it came from, and never pretends to be a link to HR.
 */
export const DriverName = ({
  employeeId,
  name,
}: {
  employeeId: string | null;
  name: string | null | undefined;
}): JSX.Element | string => {
  if (employeeId !== null) return <EmployeeName employeeId={employeeId} />;
  if (name != null && name !== '') {
    return (
      <span className="text-slate-600 dark:text-slate-300" data-legacy-name="true" title={name}>
        {name}
      </span>
    );
  }
  return '—';
};

/**
 * The same people, for a WHOLE list at once — what a search over the pool needs.
 *
 * It no longer fans out: the roster is one list and this is a lookup into it, so asking about a
 * hundred ids costs what asking about one does. The map holds only the ids that are Fleet's, so a
 * caller can still tell «not on the roster» from «not fetched yet» by whether the map is empty.
 */
export const useEmployeeRecords = (employeeIds: readonly string[]): Map<string, FleetPersonDto> => {
  const all = useFleetPeopleMap();
  const key = employeeIds.join(',');
  return useMemo(() => {
    const found = new Map<string, FleetPersonDto>();
    for (const id of employeeIds) {
      const person = all.get(id);
      if (person !== undefined) found.set(id, person);
    }
    return found;
  }, [all, key]);
};
