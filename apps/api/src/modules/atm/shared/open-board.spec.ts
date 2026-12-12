// The open board read whole (GET /atm/replenishments/board, /atm/maintenances/board) — what made
// the board cheap, pinned where it is decided:
//
//   · ONE `find`, lean, in the paged list's order (area descending, `_id` closing it), cut one row
//     past the cap — and NO count unless the cap is hit, when exactly one counts the rest;
//   · the paged list's filters and scope: open, live rows OF THE CURRENT WORK DAY OR LATER (the
//     floor, 06:00 Cairo — the owner, 2026-12-09), a bank or area resolved to its stored spellings
//     first, the caller's branch scope kept;
//   · the names those spellings — and the dropdowns — come from are ONE projected read of the same
//     rows in the board order, never a `distinct`;
//   · `ix_open_board_day` — the partial index an organization-wide caller (no branch to lead with)
//     reads the board through, keyed by open time so the read is a range from the floor — declared
//     on both logs, and in the boot index step's plan, which is what builds it in production
//     (autoIndex is off there, and the pre-deploy sync only reports);
//   · `ix_branch_open_board_day` — the same rows led by the branch, for the branch readers (most
//     ATM staff): a branch is one range of it;
//   · the board-order indexes they replaced (`ix_open_board`, `ix_branch_open_board`) are no
//     longer declared, and the boot drops them.
//
// The planner's actual choice over a backlog of hidden rows is measured against a real mongod in
// tests/integration/atm-board-work-day.spec.ts.
//
// Every name and id below is synthetic.
import { Types } from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ATM_OPEN_BOARD_MAX_ROWS, atmCurrentWorkDayStart } from '@ecms/contracts';
import { type ScopeSelector } from '../../../shared/types';
import { atmIndexBuildPlan, atmIndexedModels } from '../atm-indexes';
import { AtmReplenishmentModel } from '../replenishments/replenishment.model';
import { atmReplenishmentRepository } from '../replenishments/replenishment.repository';
import { AtmMaintenanceModel } from '../maintenances/maintenance.model';
import { atmMaintenanceRepository } from '../maintenances/maintenance.repository';
import {
  BRANCH_OPEN_BOARD_INDEX_NAME,
  OPEN_BOARD_INDEX_NAME,
  OPEN_BOARD_ORDER,
  RETIRED_OPEN_BOARD_INDEX_NAMES,
} from './open-board-index';
import { distinctOf, openBoardPredicate, type OpenNames } from './operation-log.repository';

const BRANCH = '650000000000000000000104';
const USER = '650000000000000000000201';

const rows = (n: number) =>
  Array.from({ length: n }, (_unused, i) => ({
    _id: new Types.ObjectId(),
    area: `SYN ${String(i)}`,
  }));

type Model = typeof AtmReplenishmentModel | typeof AtmMaintenanceModel;

interface Read {
  filter?: unknown;
  select?: unknown;
  sort?: unknown;
  limit?: number;
  lean: boolean;
}

/**
 * The model's `find(filter)[.select(p)].sort(s)[.limit(n)].lean().exec()`, recorded call by call.
 * A projected read (the names) answers `names`; the board read answers `board`, cut by its limit
 * as the server would.
 */
const serves = (model: Model, board: unknown[], names: OpenNames[] = []) => {
  const calls: Read[] = [];
  const find = vi.spyOn(model, 'find').mockImplementation(((filter: unknown) => {
    const seen: Read = { filter, lean: false };
    calls.push(seen);
    const chain = {
      select: (select: unknown) => {
        seen.select = select;
        return chain;
      },
      sort: (sort: unknown) => {
        seen.sort = sort;
        return chain;
      },
      limit: (limit: number) => {
        seen.limit = limit;
        return chain;
      },
      lean: () => {
        seen.lean = true;
        return chain;
      },
      exec: async () =>
        seen.select === undefined ? board.slice(0, seen.limit ?? board.length) : names,
    };
    return chain;
  }) as never);
  const count = vi
    .spyOn(model, 'countDocuments')
    .mockImplementation((() => ({ exec: async () => board.length })) as never);
  const distinct = vi.spyOn(model, 'distinct');
  return { calls, find, count, distinct };
};

afterEach(() => {
  vi.restoreAllMocks();
});

const placed = { userId: USER, branchId: BRANCH, departmentId: null, sectionId: null };

/** 02:00 Cairo on 2026-12-10: still the work day that began at 06:00 on the 9th. */
const NIGHT = new Date('2026-12-10T00:00:00.000Z');
const FLOOR = new Date('2026-12-09T04:00:00.000Z');
/** The board's own rows at NIGHT: open, opened since 06:00 Cairo on the 9th. */
const ON_BOARD = { closedAt: null, openedAt: { $gte: FLOOR } };
const organization: ScopeSelector = { scope: 'organization', ...placed };
const branch: ScopeSelector = { scope: 'branch', ...placed };

/** The open rows' names, two spellings of one bank and one area among them. */
const NAMES: OpenNames[] = [
  { bankName: 'SYN QNB', area: 'SYN Agami' },
  { bankName: 'SYN QNB ', area: 'SYN Agami ' },
  { bankName: 'SYN NBE', area: 'SYN Smouha' },
  { bankName: 'SYN NBE', area: 'SYN Miami' },
  { bankName: 'SYN CIB', area: 'SYN Miami' },
];

describe.each([
  ['replenishment', AtmReplenishmentModel, atmReplenishmentRepository],
  ['maintenance', AtmMaintenanceModel, atmMaintenanceRepository],
] as const)('the %s board read', (_kind, model, repository) => {
  it('is one find in the board order, lean, cut one past the cap — and counts nothing', async () => {
    const { calls, find, count } = serves(model, rows(130));
    const board = await repository.listOpenBoard({ scope: organization });
    expect(find).toHaveBeenCalledTimes(1);
    expect(count).not.toHaveBeenCalled();
    const [read] = calls;
    expect(read?.sort).toEqual({ area: -1, _id: -1 });
    expect(read?.sort).toEqual(OPEN_BOARD_ORDER);
    expect(read?.limit).toBe(ATM_OPEN_BOARD_MAX_ROWS + 1);
    expect(read?.lean).toBe(true);
    expect(board.items).toHaveLength(130);
    expect(board).toMatchObject({ truncated: false, totalItems: 130 });
  });

  it('reads the open, live rows of the current work day and later — the partial index’s predicate, from the floor', async () => {
    const { calls } = serves(model, []);
    await repository.listOpenBoard({ scope: organization, now: NIGHT });
    // Organization-wide: no branch narrowing, so the company's open rows above the floor.
    expect(calls[0]?.filter).toEqual({ $and: [{ isDeleted: false }, ON_BOARD] });
  });

  it('reads from the floor of the work day it is read in, at the time it is read by default', async () => {
    const { calls } = serves(model, []);
    await repository.listOpenBoard({ scope: organization });
    const filter = calls[0]?.filter as { $and: { openedAt?: { $gte: Date } }[] };
    expect(filter.$and[1]?.openedAt?.$gte).toEqual(atmCurrentWorkDayStart(new Date()));
  });

  it('keeps the caller’s branch scope', async () => {
    const { calls } = serves(model, []);
    await repository.listOpenBoard({ scope: branch, now: NIGHT });
    expect(JSON.stringify(calls[0]?.filter)).toContain(BRANCH);
    expect(JSON.stringify(calls[0]?.filter)).toContain('"closedAt":null');
    expect(JSON.stringify(calls[0]?.filter)).toContain(FLOOR.toISOString());
  });

  it('resolves a bank and an area to their stored spellings from ONE names read', async () => {
    const { calls, distinct } = serves(model, [], NAMES);
    await repository.listOpenBoard({
      scope: organization,
      banks: ['SYN QNB'],
      areas: ['SYN Agami'],
      now: NIGHT,
    });
    expect(distinct).not.toHaveBeenCalled();
    expect(calls).toHaveLength(2);
    const [names, board] = calls;
    // The names: the board's rows in scope (above the floor), projected, in the board order.
    expect(names?.filter).toEqual({ $and: [{ isDeleted: false }, ON_BOARD] });
    expect(names?.select).toEqual({ bankName: 1, area: 1 });
    expect(names?.sort).toEqual(OPEN_BOARD_ORDER);
    expect(board?.filter).toEqual({
      $and: [
        { isDeleted: false },
        {
          ...ON_BOARD,
          bankName: { $in: ['SYN QNB', 'SYN QNB '] },
          area: { $in: ['SYN Agami', 'SYN Agami '] },
        },
      ],
    });
  });

  it('an unfiltered board reads no names at all', async () => {
    const { calls } = serves(model, rows(3), NAMES);
    await repository.listOpenBoard({ scope: organization, banks: [], areas: [] });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.select).toBeUndefined();
  });

  it('a board past the cap is cut there, says so, and is counted once', async () => {
    const { find, count } = serves(model, rows(12));
    const board = await repository.listOpenBoard({ scope: organization }, 10);
    expect(find).toHaveBeenCalledTimes(1);
    expect(count).toHaveBeenCalledTimes(1);
    expect(board.items).toHaveLength(10);
    expect(board).toMatchObject({ truncated: true, totalItems: 12 });
  });

  it('a board exactly at the cap is whole, and not counted', async () => {
    const { count } = serves(model, rows(10));
    const board = await repository.listOpenBoard({ scope: organization }, 10);
    expect(count).not.toHaveBeenCalled();
    expect(board).toMatchObject({ truncated: false, totalItems: 10 });
  });

  it('the dropdowns come from the same one read — every bank, and the chosen banks’ areas', async () => {
    const { calls, distinct } = serves(model, [], NAMES);
    expect(await repository.facets(organization, [])).toEqual({
      banks: ['SYN CIB', 'SYN NBE', 'SYN QNB'],
      areas: ['SYN Agami', 'SYN Miami', 'SYN Smouha'],
    });
    // A chosen bank narrows the areas through every stored spelling of it; the banks stay whole.
    expect(await repository.facets(organization, ['SYN QNB'])).toEqual({
      banks: ['SYN CIB', 'SYN NBE', 'SYN QNB'],
      areas: ['SYN Agami'],
    });
    expect(await repository.facets(organization, ['SYN NBE', 'SYN CIB'])).toEqual({
      banks: ['SYN CIB', 'SYN NBE', 'SYN QNB'],
      areas: ['SYN Miami', 'SYN Smouha'],
    });
    // A chosen bank nothing open carries offers no area.
    expect((await repository.facets(organization, ['SYN GONE'])).areas).toEqual([]);
    expect(distinct).not.toHaveBeenCalled();
    expect(calls).toHaveLength(4);
    expect(
      calls.every((read) => JSON.stringify(read.sort) === JSON.stringify(OPEN_BOARD_ORDER)),
    ).toBe(true);
    // The dropdowns read the board's rows only — a hidden row's bank or area is never offered.
    await repository.facets(organization, [], NIGHT);
    expect(calls[4]?.filter).toEqual({ $and: [{ isDeleted: false }, ON_BOARD] });
  });

  it('the paged open list reads the same rows — from the same floor', async () => {
    const list = vi.spyOn(repository, 'list').mockResolvedValue({
      items: [],
      meta: { page: 1, pageSize: 50, totalItems: 0, totalPages: 1 },
    });
    await repository.listOpen({ scope: organization, page: 1, pageSize: 50, now: NIGHT });
    expect(list.mock.calls[0]?.[0]).toMatchObject({ filter: ON_BOARD, sortBy: 'area' });
  });
});

describe('distinctOf', () => {
  it('lists each stored value once, spellings kept apart, in first-seen order', () => {
    expect(distinctOf(NAMES, 'bankName')).toEqual(['SYN QNB', 'SYN QNB ', 'SYN NBE', 'SYN CIB']);
    expect(distinctOf(NAMES, 'area')).toEqual([
      'SYN Agami',
      'SYN Agami ',
      'SYN Smouha',
      'SYN Miami',
    ]);
  });

  it('skips a row that carries no such field, as `distinct` did', () => {
    const odd = [{ bankName: 'SYN NBE' } as OpenNames, ...NAMES.slice(0, 1)];
    expect(distinctOf(odd, 'area')).toEqual(['SYN Agami']);
  });
});

describe('openBoardPredicate — the floor is the work day, 06:00 Cairo', () => {
  it('at 02:00 the floor is yesterday 06:00; from 06:00 it is today 06:00', () => {
    expect(openBoardPredicate(NIGHT)).toEqual(ON_BOARD);
    expect(openBoardPredicate(new Date('2026-12-10T03:59:59.999Z'))).toEqual(ON_BOARD);
    expect(openBoardPredicate(new Date('2026-12-10T04:00:00.000Z'))).toEqual({
      closedAt: null,
      openedAt: { $gte: new Date('2026-12-10T04:00:00.000Z') },
    });
  });
});

describe('ix_open_board_day — the index the board is read through', () => {
  it.each([
    ['replenishment', AtmReplenishmentModel],
    ['maintenance', AtmMaintenanceModel],
  ] as const)('%s: keyed by open time, partial on the open live rows', (_kind, model) => {
    const plan = atmIndexBuildPlan(model.schema.indexes());
    const entry = plan.find((item) => item.options['name'] === OPEN_BOARD_INDEX_NAME);
    expect(OPEN_BOARD_INDEX_NAME).toBe('ix_open_board_day');
    // A range from the work day's floor: the hidden rows below it are never read.
    expect(entry?.keys).toEqual({ openedAt: 1 });
    expect(entry?.unique).toBe(false);
    expect(entry?.options['partialFilterExpression']).toEqual({
      closedAt: null,
      isDeleted: false,
    });
  });

  it('is built in production by the boot index step — both logs are on its list', () => {
    const listed = new Map(atmIndexedModels().map((entry) => [entry.collection, entry]));
    for (const collection of ['atm_replenishments', 'atm_maintenances']) {
      const entry = listed.get(collection);
      expect(entry, collection).toBeDefined();
      const plan = atmIndexBuildPlan(entry?.model.schema.indexes() ?? []);
      expect(
        plan.map((item) => item.options['name']),
        collection,
      ).toContain(OPEN_BOARD_INDEX_NAME);
      // Never one of the names the step drops.
      expect(entry?.retired ?? [], collection).not.toContain(OPEN_BOARD_INDEX_NAME);
    }
  });

  it.each([
    ['replenishment', AtmReplenishmentModel],
    ['maintenance', AtmMaintenanceModel],
  ] as const)(
    '%s: a branch reader has its own — the branch, then the open time, same rows',
    (_kind, model) => {
      const plan = atmIndexBuildPlan(model.schema.indexes());
      const entry = plan.find((item) => item.options['name'] === BRANCH_OPEN_BOARD_INDEX_NAME);
      expect(BRANCH_OPEN_BOARD_INDEX_NAME).toBe('ix_branch_open_board_day');
      expect(entry?.keys).toEqual({ branchId: 1, openedAt: 1 });
      expect(entry?.unique).toBe(false);
      expect(entry?.options['partialFilterExpression']).toEqual({
        closedAt: null,
        isDeleted: false,
      });
    },
  );

  it('builds the branch one at boot too, and never drops it', () => {
    for (const entry of atmIndexedModels()) {
      if (!['atm_replenishments', 'atm_maintenances'].includes(entry.collection)) continue;
      const names = atmIndexBuildPlan(entry.model.schema.indexes()).map(
        (item) => item.options['name'],
      );
      expect(names, entry.collection).toContain(BRANCH_OPEN_BOARD_INDEX_NAME);
      expect(entry.retired ?? [], entry.collection).not.toContain(BRANCH_OPEN_BOARD_INDEX_NAME);
    }
  });

  it.each([
    ['replenishment', AtmReplenishmentModel],
    ['maintenance', AtmMaintenanceModel],
  ] as const)(
    '%s: the board-order indexes are no longer declared, and the boot drops them',
    (_kind, model) => {
      const names = atmIndexBuildPlan(model.schema.indexes()).map((item) => item.options['name']);
      expect(RETIRED_OPEN_BOARD_INDEX_NAMES).toEqual(['ix_open_board', 'ix_branch_open_board']);
      for (const retired of RETIRED_OPEN_BOARD_INDEX_NAMES) expect(names).not.toContain(retired);
      const listed = atmIndexedModels().find((entry) => entry.model === (model as unknown));
      expect(listed?.retired).toEqual(expect.arrayContaining([...RETIRED_OPEN_BOARD_INDEX_NAMES]));
    },
  );

  it('keeps the branch board index the branch callers already use', () => {
    for (const model of [AtmReplenishmentModel, AtmMaintenanceModel]) {
      const plan = atmIndexBuildPlan(model.schema.indexes());
      const branchIndex = plan.find((item) => item.options['name'] === 'ix_branch_open_area');
      expect(branchIndex?.keys).toEqual({ branchId: 1, closedAt: 1, area: -1 });
    }
  });
});
