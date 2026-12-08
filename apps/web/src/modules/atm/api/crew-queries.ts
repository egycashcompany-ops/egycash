// TanStack Query hooks for «لوحة تشغيلة الصراف الآلي» (ADR-013; docs/12-planning/atm-crew-board.md
// §10.6). Keys follow the platform factory — ['atm', feature, kind, params] — and name the families
// the realtime registry invalidates for `atm.crewAssignment`, `atm.crewRole` and `atm.crewBoard`
// (§11.3), and for the three Operations catalogs the board reads (`operations.sector`,
// `operations.shiftType`, `operations.area`, DA-21), so a save here and a save on another desk go
// stale identically.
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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ErrorCodes,
  type AtmCrewBoardDto,
  type AtmCrewRolePersonDto,
  type AtmCrewRolesDto,
  type SaveAtmCrewPlan,
  type SetAtmCrewRole,
} from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { featureKey, listKey } from '../../../shared/lib/query-keys';
import * as api from './crew-api';

const MODULE = 'atm';

/** The crew screens' key families — also the prefixes the realtime registry names. */
export const atmCrewKeys = {
  context: featureKey(MODULE, 'crewContext'),
  board: featureKey(MODULE, 'crewBoard'),
  roles: featureKey(MODULE, 'crewRoles'),
};

export const atmCrewContextKey = (): readonly unknown[] => listKey(MODULE, 'crewContext');
/** One branch's day; no date → the server's tomorrow, the board's default (DA-1). */
export const atmCrewBoardKey = (date: string | null, branchId: string | null): readonly unknown[] =>
  listKey(MODULE, 'crewBoard', { date: date ?? 'tomorrow', branchId });
/** «القادة والأخصائيون» of one branch. */
export const atmCrewRolesKey = (branchId: string | null): readonly unknown[] =>
  listKey(MODULE, 'crewRoles', { branchId });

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

/** «القادة والأخصائيون» of ONE branch — asked only with a branch the context offered. */
export const useAtmCrewRoles = (branchId: string | null) =>
  useQuery({
    queryKey: atmCrewRolesKey(branchId),
    queryFn: () => api.getAtmCrewRoles(branchId ?? ''),
    enabled: branchId !== null,
  });

/** One person of the cached list, with what changed. */
const patchRolePerson =
  (employeeId: string, patch: Pick<AtmCrewRolePersonDto, 'role' | 'roleRecorded'>) =>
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
      // The board's pools and its slot lists read the role (D7).
      void client.invalidateQueries({ queryKey: atmCrewKeys.board });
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
