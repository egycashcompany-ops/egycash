// TanStack Query hooks for «لوحة تشغيلة الصراف الآلي» (ADR-013; docs/12-planning/atm-crew-board.md
// §10.6). Keys follow the platform factory — ['atm', feature, kind, params] — and name the families
// the realtime registry invalidates for `atm.crewAssignment`, `atm.crewRole` and `atm.crewBoard`
// (§11.3), for ATM's own lists (`atm.crewLists`) and for Operations' areas (`operations.area`, DA-21),
// so a save here and a save on another desk go stale identically.
//
// THE ORDER OF THE READS (§10.1): the context first; the board is asked only with a branch the
// context offered, so a branch remembered on this browser by another account, or a stale link, never
// reaches the server as a 400.
//
// The save declares `onError`, which opts it out of the global toast (`shared/lib/query-client.ts`):
// the page alone words a refusal — on its row and box, and in one toast (§10.12). A stale draft
// (`ATM_CREW_PLAN_STALE`) re-reads the board, so the page rebases the draft under the new answer.
//
// «القادة والأخصائيون» (§10.13, DA-13): a press saves at once, one person at a time. The screen shows
// the new role before the answer (optimistic) and puts that one person back as he was on a refusal,
// which the screen alone words; the board's pools read the role, so a saved one stales the board.
//
// «الطاقم الثابت للصراف الآلي» (§22.8.1): one branch's standing crew, read and saved as a whole page,
// as the board's day is. Its save stales every board of the branch in this tab — every day not yet
// saved shows the standing crew (SC-16) — and a role saved here stales it, as its pools read the role.
//
// «القطاعات والخطوط» (docs/12-planning/atm-crew-lists.md §6.1): one read, and a write a gesture. Every
// write, refused or not, re-reads the page and stales both boards, which offer the lists.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ErrorCodes,
  type AtmCrewBoardDto,
  type AtmCrewRolePersonDto,
  type AtmCrewRolesDto,
  type AtmStandingCrewDto,
  type AtmStandingOrdinal,
  type AddAtmCrewLines,
  type CreateAtmCrewSector,
  type CreateAtmCrewType,
  type MyAtmCrewDto,
  type OrderAtmCrewLines,
  type OrderAtmCrewSectors,
  type OrderAtmCrewTypes,
  type SaveAtmCrewPlan,
  type SaveAtmStandingCrew,
  type SetAtmCrewRelease,
  type SetAtmCrewNickname,
  type SetAtmCrewRole,
  type UpdateAtmCrewLine,
  type UpdateAtmCrewSector,
  type UpdateAtmCrewType,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { featureKey, listKey } from '../../../shared/lib/query-keys';
import { atmLeaderOptionsKey } from './atm-queries';
import * as api from './crew-api';

const MODULE = 'atm';

/** The crew screens' key families — also the prefixes the realtime registry names. */
export const atmCrewKeys = {
  context: featureKey(MODULE, 'crewContext'),
  board: featureKey(MODULE, 'crewBoard'),
  roles: featureKey(MODULE, 'crewRoles'),
  /** «الطاقم الثابت للصراف الآلي» (§22.8.1). */
  standing: featureKey(MODULE, 'standingCrew'),
  /** «القطاعات والخطوط» — sectors, lines and types. */
  lists: featureKey(MODULE, 'crewLists'),
};

export const atmCrewContextKey = (): readonly unknown[] => listKey(MODULE, 'crewContext');
/** One branch's day; no date → the server's tomorrow, the board's default (DA-1). */
export const atmCrewBoardKey = (date: string | null, branchId: string | null): readonly unknown[] =>
  listKey(MODULE, 'crewBoard', { date: date ?? 'tomorrow', branchId });
/** «القادة والأخصائيون» of one branch. */
export const atmCrewRolesKey = (branchId: string | null): readonly unknown[] =>
  listKey(MODULE, 'crewRoles', { branchId });
/** One of a branch's two standing crews (§26) — no date: the standing crew is no day's. */
export const atmStandingCrewKey = (
  branchId: string | null,
  ordinal: AtmStandingOrdinal,
): readonly unknown[] => listKey(MODULE, 'standingCrew', { branchId, ordinal });

/** «تشغيلتي» — one answer a login. */
export const myAtmCrewKey = (): readonly unknown[] => listKey(MODULE, 'myCrew');

/** «القطاعات والخطوط» — one page, whichever branch it shows. */
export const atmCrewListsKey = (): readonly unknown[] => listKey(MODULE, 'crewLists');

const reportedByCaller = (): void => undefined;

/** The branches the board may be read for. Grants change rarely: five minutes fresh. */
export const useAtmCrewContext = () =>
  useQuery({
    queryKey: atmCrewContextKey(),
    queryFn: () => api.getAtmCrewContext(),
    staleTime: 5 * 60_000,
  });

/** ONE branch's day — asked only with a branch the context offered. */
export const useAtmCrewBoard = (date: string | null, branchId: string | null) =>
  useQuery({
    queryKey: atmCrewBoardKey(date, branchId),
    queryFn: () => api.getAtmCrewBoard(date, branchId ?? ''),
    enabled: branchId !== null,
  });

/**
 * «حفظ (n)» — the whole day of the branch (§8.7). On success the answered board is the board: it is
 * written into the read the page asked (`asked`, the address's day — null for tomorrow), so the draft
 * starts again from it. A stale draft re-reads the board, and the page rebases under it.
 */
export const useSaveAtmCrewPlan = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ body }: { body: SaveAtmCrewPlan; asked: string | null }) =>
      api.saveAtmCrewPlan(body),
    onSuccess: (answer, { body, asked }) => {
      // The board as a read answers it — without the save's own count — so the next read of the
      // same day finds the same data, and the draft is not rebased over nothing.
      const board: AtmCrewBoardDto & { changedCount?: number } = { ...answer };
      delete board.changedCount;
      client.setQueryData<AtmCrewBoardDto>(atmCrewBoardKey(asked, body.branchId), board);
    },
    onError: (failure, { body, asked }) => {
      if (failure instanceof ApiError && failure.code === ErrorCodes.ATM_CREW_PLAN_STALE) {
        void client.invalidateQueries({ queryKey: atmCrewBoardKey(asked, body.branchId) });
      }
      reportedByCaller();
    },
  });
};

/**
 * «وقت نزول التشغيلة» (§25): the branch's, for every day of it — so every board read is stale. Its
 * refusal is the app's ordinary toast; the window stays open.
 */
export const useSetAtmCrewRelease = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: SetAtmCrewRelease) => api.setAtmCrewRelease(body),
    onSuccess: () => client.invalidateQueries({ queryKey: atmCrewKeys.board }),
  });
};

/**
 * «تشغيلتي» (§25) — the signed-in person's own days. Asked again each time the page opens or comes
 * back into view: a tap on the notice lands there, and the plan it speaks of is a minute old.
 */
export const useMyAtmCrew = (enabled: boolean) => {
  const client = useQueryClient();
  return useQuery({
    queryKey: myAtmCrewKey(),
    queryFn: () => api.getMyAtmCrew(),
    enabled,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
    // Read for every employee, drawn for a crew's: a failed re-read of a card that is not on the page
    // is no news to its reader.
    meta: {
      pageShows: () => (client.getQueryData<MyAtmCrewDto>(myAtmCrewKey())?.days.length ?? 0) === 0,
    },
  });
};

/** «القادة والأخصائيون» of ONE branch — asked only with a branch the context offered. */
export const useAtmCrewRoles = (branchId: string | null) =>
  useQuery({
    queryKey: atmCrewRolesKey(branchId),
    queryFn: () => api.getAtmCrewRoles(branchId ?? ''),
    enabled: branchId !== null,
  });

/** One person of the cached list, with what changed. */
const patchRolePerson =
  (
    employeeId: string,
    patch: Partial<Pick<AtmCrewRolePersonDto, 'role' | 'roleRecorded' | 'nickname'>>,
  ) =>
  (current: AtmCrewRolesDto | undefined): AtmCrewRolesDto | undefined =>
    current === undefined
      ? undefined
      : {
          ...current,
          people: current.people.map((person) =>
            person.employeeId === employeeId ? { ...person, ...patch } : person,
          ),
        };

/**
 * One press of «قائد» / «أخصائي» (B3): the role shows at once; the answer is kept; a refusal puts
 * the person back as he was — that person only, so another press still on its way keeps its own.
 */
export const useSetAtmCrewRole = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ employeeId, body }: { employeeId: string; body: SetAtmCrewRole }) =>
      api.setAtmCrewRole(employeeId, body),
    onMutate: async ({ employeeId, body }) => {
      const key = atmCrewRolesKey(body.branchId);
      // A read on its way would land the role as it was over the one just pressed.
      await client.cancelQueries({ queryKey: key });
      const before = client
        .getQueryData<AtmCrewRolesDto>(key)
        ?.people.find((person) => person.employeeId === employeeId);
      client.setQueryData<AtmCrewRolesDto>(
        key,
        patchRolePerson(employeeId, { role: body.role, roleRecorded: true }),
      );
      return { before };
    },
    onSuccess: (person, { employeeId, body }) => {
      client.setQueryData<AtmCrewRolesDto>(
        atmCrewRolesKey(body.branchId),
        patchRolePerson(employeeId, { role: person.role, roleRecorded: person.roleRecorded }),
      );
      // The board's pools and its slot lists read the role (D7), and so do the standing page's.
      void client.invalidateQueries({ queryKey: atmCrewKeys.board });
      void client.invalidateQueries({ queryKey: atmCrewKeys.standing });
    },
    onError: (_failure, { employeeId, body }, pressed) => {
      const before = pressed?.before;
      if (before !== undefined) {
        client.setQueryData<AtmCrewRolesDto>(
          atmCrewRolesKey(body.branchId),
          patchRolePerson(employeeId, { role: before.role, roleRecorded: before.roleRecorded }),
        );
      }
      reportedByCaller();
    },
  });
};

/**
 * One person's «اسم الشهرة» (§27). The box shows what was typed until the answer, so nothing is laid over
 * the list before it; the answer is kept, and every list searched by it is read again: the board's, the
 * standing page's and the leaders' of the maintenances and the feedings. The screen words a refusal.
 */
export const useSetAtmCrewNickname = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ employeeId, body }: { employeeId: string; body: SetAtmCrewNickname }) =>
      api.setAtmCrewNickname(employeeId, body),
    // A read on its way would land the nickname as it was over the one just saved.
    onMutate: ({ body }) => client.cancelQueries({ queryKey: atmCrewRolesKey(body.branchId) }),
    onSuccess: (person, { employeeId, body }) => {
      client.setQueryData<AtmCrewRolesDto>(
        atmCrewRolesKey(body.branchId),
        patchRolePerson(employeeId, { nickname: person.nickname }),
      );
      void client.invalidateQueries({ queryKey: atmCrewKeys.board });
      void client.invalidateQueries({ queryKey: atmCrewKeys.standing });
      void client.invalidateQueries({ queryKey: atmLeaderOptionsKey() });
    },
    onError: () => reportedByCaller(),
  });
};

/** One standing crew of ONE branch — asked only with a branch the context offered. */
export const useAtmStandingCrew = (branchId: string | null, ordinal: AtmStandingOrdinal) =>
  useQuery({
    queryKey: atmStandingCrewKey(branchId, ordinal),
    queryFn: () => api.getAtmStandingCrew(branchId ?? '', ordinal),
    enabled: branchId !== null,
  });

/**
 * «حفظ» on the standing page (§22.7.3): the whole page of one crew of the branch. On success the answered page is
 * the page — written into its read, so the draft starts again from it — and every board of the branch
 * is stale: each day not yet saved shows the standing crew (SC-16). A stale page re-reads, and the
 * page rebases under it; the page alone words a refusal (`onError` opts out of the global toast).
 */
export const useSaveAtmStandingCrew = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveAtmStandingCrew) => api.saveAtmStandingCrew(body),
    onSuccess: (answer, body) => {
      // The page as a read answers it — without the save's own count.
      const page: AtmStandingCrewDto & { changedCount?: number } = { ...answer };
      delete page.changedCount;
      client.setQueryData<AtmStandingCrewDto>(
        atmStandingCrewKey(body.branchId, body.ordinal),
        page,
      );
      void client.invalidateQueries({ queryKey: atmCrewKeys.board });
    },
    onError: (failure, body) => {
      if (failure instanceof ApiError && failure.code === ErrorCodes.ATM_STANDING_CREW_STALE) {
        void client.invalidateQueries({
          queryKey: atmStandingCrewKey(body.branchId, body.ordinal),
        });
      }
      reportedByCaller();
    },
  });
};

/** «القطاعات والخطوط» — everything the caller reads of the three lists. */
export const useAtmCrewLists = () =>
  useQuery({ queryKey: atmCrewListsKey(), queryFn: () => api.getAtmCrewLists() });

/**
 * A write of the lists. The page's re-read is RETURNED, so a dragged order is let go of and a dialog
 * closes only once the page holds the answer; a refusal (a name taken, a version gone by) re-reads it
 * too, and the page alone words it. `onRefused` — for a button on a card: called even when the card has
 * left the screen since (another tab, another branch), where the press's own callbacks are not.
 */
const useListsWrite = <V, R>(
  mutationFn: (variables: V) => Promise<R>,
  onRefused: (failure: Error) => void = reportedByCaller,
) => {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSettled: () => {
      void client.invalidateQueries({ queryKey: atmCrewKeys.board });
      void client.invalidateQueries({ queryKey: atmCrewKeys.standing });
      return client.invalidateQueries({ queryKey: atmCrewKeys.lists });
    },
    onError: onRefused,
  });
};

export const useCreateAtmCrewSector = () =>
  useListsWrite((body: CreateAtmCrewSector) => api.createAtmCrewSector(body));
type OnRefused = (failure: Error) => void;

export const useUpdateAtmCrewSector = (onRefused?: OnRefused) =>
  useListsWrite(
    ({ id, body }: { id: string; body: UpdateAtmCrewSector }) => api.updateAtmCrewSector(id, body),
    onRefused,
  );
export const useOrderAtmCrewSectors = (onRefused?: OnRefused) =>
  useListsWrite((body: OrderAtmCrewSectors) => api.orderAtmCrewSectors(body), onRefused);

export const useAddAtmCrewLines = () =>
  useListsWrite(({ sectorId, body }: { sectorId: string; body: AddAtmCrewLines }) =>
    api.addAtmCrewLines(sectorId, body),
  );
export const useUpdateAtmCrewLine = (onRefused?: OnRefused) =>
  useListsWrite(
    ({ id, body }: { id: string; body: UpdateAtmCrewLine }) => api.updateAtmCrewLine(id, body),
    onRefused,
  );
export const useOrderAtmCrewLines = (sectorId: string, onRefused?: OnRefused) =>
  useListsWrite((body: OrderAtmCrewLines) => api.orderAtmCrewLines(sectorId, body), onRefused);

export const useCreateAtmCrewType = () =>
  useListsWrite((body: CreateAtmCrewType) => api.createAtmCrewType(body));
export const useUpdateAtmCrewType = () =>
  useListsWrite(({ id, body }: { id: string; body: UpdateAtmCrewType }) =>
    api.updateAtmCrewType(id, body),
  );
export const useOrderAtmCrewTypes = () =>
  useListsWrite((body: OrderAtmCrewTypes) => api.orderAtmCrewTypes(body));
