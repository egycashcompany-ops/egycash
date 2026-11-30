// The attendance areas HR draws (D13) — what may be saved, and what the page is answered.
//
// The shape rules are pure (`areaShapeIssues`); the service around them is driven against an
// in-memory store with the repository's own version rule, so a save, an edit, a pause and a removal
// are each seen with the audit row they leave and the usage and editor name the page shows.
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorCodes, type GeoPoint } from '@ecms/contracts';
import { AppError } from '../../../../shared/errors';
import { type AuthContext } from '../../../../shared/types';
import {
  AREA_USAGE_WINDOW_DAYS,
  areaShapeIssues,
  attendanceAreaService,
} from './attendance-area.service';

type Row = Record<string, unknown> & { _id: Types.ObjectId; __v: number };

const world = vi.hoisted(() => ({
  areas: [] as Record<string, unknown>[],
  usage: new Map<string, number>(),
  usageSince: [] as Date[],
  names: new Map<string, string>(),
  audit: [] as {
    entityRef: { entityType: string; entityId: string };
    action: string;
    changes: { field: string }[];
  }[],
}));

vi.mock('./attendance-area.repository', async () => {
  const { NotFoundError, StaleDocumentError } = await import('../../../../shared/errors');
  const { Types: T } = await import('mongoose');
  const live = (id: string) =>
    world.areas.find((a) => String(a['_id']) === id && a['isDeleted'] !== true) ?? null;
  return {
    attendanceAreaRepository: {
      listLive: async () => world.areas.filter((a) => a['isDeleted'] !== true),
      getById: async (id: string) => {
        const row = live(id);
        if (row === null) throw new NotFoundError();
        return { ...row };
      },
      create: async (data: Record<string, unknown>, meta: { by: string }) => {
        const by = new T.ObjectId(meta.by);
        const row = {
          ...data,
          _id: new T.ObjectId(),
          __v: 0,
          isDeleted: false,
          createdBy: by,
          updatedBy: by,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        world.areas.push(row);
        return { ...row };
      },
      updateById: async (
        id: string,
        set: Record<string, unknown>,
        meta: { by: string; version: number },
      ) => {
        const row = live(id);
        if (row === null) throw new NotFoundError();
        if (row['__v'] !== meta.version) throw new StaleDocumentError();
        Object.assign(row, set, {
          updatedBy: new T.ObjectId(meta.by),
          updatedAt: new Date(),
          __v: (row['__v'] as number) + 1,
        });
        return { ...row };
      },
      softDeleteById: async (id: string) => {
        const row = live(id);
        if (row === null) throw new NotFoundError();
        row['isDeleted'] = true;
        return { ...row };
      },
    },
  };
});
vi.mock('../punches', () => ({
  punchRepository: {
    countMobileByArea: async (since: Date) => {
      world.usageSince.push(since);
      return world.usage;
    },
  },
}));
vi.mock('./mobile-labels', () => ({
  userNamesOf: async (ids: readonly (string | null)[]) =>
    new Map(
      ids.flatMap((id) => {
        const name = id === null ? undefined : world.names.get(id);
        return id === null || name === undefined ? [] : [[id, name] as const];
      }),
    ),
}));
vi.mock('../../../../platform/audit', () => ({
  auditService: {
    record: async (entry: (typeof world.audit)[number]) => {
      world.audit.push(entry);
    },
  },
}));

const HR = new Types.ObjectId().toString();
const ctx = (userId = HR): AuthContext => ({
  userId,
  sessionId: 'session-hr',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions: { 'attendanceArea.view': 'organization', 'attendanceArea.manage': 'organization' },
  permissionVersion: 1,
  isPrivileged: false,
});

/** A square about 110 m on a side, in Cairo — comfortably above the 100 m² floor. */
const SQUARE: GeoPoint[] = [
  { lat: 30.0444, lng: 31.2357 },
  { lat: 30.0444, lng: 31.2369 },
  { lat: 30.0454, lng: 31.2369 },
  { lat: 30.0454, lng: 31.2357 },
];
/** A bow tie: its two sides cross. */
const BOW_TIE: GeoPoint[] = [
  { lat: 30.0444, lng: 31.2357 },
  { lat: 30.0454, lng: 31.2369 },
  { lat: 30.0444, lng: 31.2369 },
  { lat: 30.0454, lng: 31.2357 },
];
/** Three points a metre apart — a slip of the mouse. */
const SLIVER: GeoPoint[] = [
  { lat: 30.0444, lng: 31.2357 },
  { lat: 30.04441, lng: 31.2357 },
  { lat: 30.0444, lng: 31.23571 },
];

const validationCodes = async (run: Promise<unknown>): Promise<string[]> => {
  const error = await run.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(ErrorCodes.VALIDATION_FAILED);
  return ((error as AppError).details ?? []).map((d) => d.code);
};

beforeEach(() => {
  world.areas = [];
  world.usage = new Map();
  world.usageSince = [];
  world.names = new Map([[HR, 'مسؤول الموارد']]);
  world.audit = [];
});

describe('areaShapeIssues — what a write may say about the shape', () => {
  it('accepts a simple outline of a real size', () => {
    expect(areaShapeIssues('polygon', { points: SQUARE })).toEqual([]);
  });

  it('refuses an outline whose sides cross, and one too small to be a place', () => {
    expect(areaShapeIssues('polygon', { points: BOW_TIE }).map((d) => d.code)).toEqual([
      'SELF_INTERSECTION',
    ]);
    expect(areaShapeIssues('polygon', { points: SLIVER }).map((d) => d.code)).toEqual([
      'TOO_SMALL',
    ]);
  });

  it('names the field each problem is about', () => {
    expect(areaShapeIssues('polygon', { points: BOW_TIE })[0]?.field).toBe('body.points');
  });

  it('refuses a centre or a radius on an outline, and an outline on a circle', () => {
    expect(
      areaShapeIssues('polygon', { center: { lat: 30, lng: 31 }, radiusMeters: 50 }).map((d) => [
        d.field,
        d.code,
      ]),
    ).toEqual([
      ['body.center', 'NOT_A_CIRCLE'],
      ['body.radiusMeters', 'NOT_A_CIRCLE'],
    ]);
    expect(areaShapeIssues('circle', { points: SQUARE }).map((d) => d.code)).toEqual([
      'NOT_A_POLYGON',
    ]);
  });

  it('leaves an edit that does not touch the shape alone', () => {
    expect(areaShapeIssues('polygon', {})).toEqual([]);
    expect(areaShapeIssues('circle', { center: { lat: 30, lng: 31 }, radiusMeters: 50 })).toEqual(
      [],
    );
  });
});

describe('the areas service', () => {
  it('saves an outline active, audits it, and answers it with its usage and editor', async () => {
    const area = await attendanceAreaService.create(ctx(), {
      shape: 'polygon',
      name: 'المقر الرئيسي',
      points: SQUARE,
      note: null,
    });
    expect(area).toMatchObject({
      name: 'المقر الرئيسي',
      shape: 'polygon',
      points: SQUARE,
      center: null,
      radiusMeters: null,
      isActive: true,
      note: null,
      punchesLast30Days: 0,
      updatedByName: 'مسؤول الموارد',
    });
    expect(world.audit).toHaveLength(1);
    expect(world.audit[0]).toMatchObject({
      action: 'create',
      entityRef: { entityType: 'attendanceArea', entityId: area.id },
    });
  });

  it('saves a circle with its centre and radius and no outline', async () => {
    const area = await attendanceAreaService.create(ctx(), {
      shape: 'circle',
      name: 'فرع المعادي',
      center: { lat: 29.96, lng: 31.25 },
      radiusMeters: 150,
    });
    expect(area).toMatchObject({
      shape: 'circle',
      points: [],
      center: { lat: 29.96, lng: 31.25 },
      radiusMeters: 150,
    });
  });

  it('refuses an outline that crosses itself, and stores nothing', async () => {
    expect(
      await validationCodes(
        attendanceAreaService.create(ctx(), { shape: 'polygon', name: 'x', points: BOW_TIE }),
      ),
    ).toEqual(['SELF_INTERSECTION']);
    expect(world.areas).toEqual([]);
    expect(world.audit).toEqual([]);
  });

  it('counts the phone punches of the last thirty days, per area, in one read', async () => {
    const a = await attendanceAreaService.create(ctx(), {
      shape: 'polygon',
      name: 'أ',
      points: SQUARE,
    });
    const b = await attendanceAreaService.create(ctx(), {
      shape: 'circle',
      name: 'ب',
      center: { lat: 29.96, lng: 31.25 },
      radiusMeters: 100,
    });
    world.usage = new Map([[a.id, 42]]);
    world.usageSince = [];
    const before = Date.now();
    const listed = await attendanceAreaService.list(ctx());
    expect(listed.map((x) => [x.id, x.punchesLast30Days])).toEqual([
      [a.id, 42],
      [b.id, 0],
    ]);
    expect(world.usageSince).toHaveLength(1);
    const since = world.usageSince[0]?.getTime() ?? 0;
    const windowMs = AREA_USAGE_WINDOW_DAYS * 24 * 60 * 60 * 1000;
    expect(since).toBeGreaterThanOrEqual(before - windowMs);
    expect(since).toBeLessThanOrEqual(Date.now() - windowMs);
  });

  it('edits the outline of an outline, and audits what changed', async () => {
    const area = await attendanceAreaService.create(ctx(), {
      shape: 'polygon',
      name: 'أ',
      points: SQUARE,
    });
    world.audit = [];
    const bigger = SQUARE.map((p, i) => (i === 2 ? { lat: 30.0464, lng: p.lng } : p));
    const edited = await attendanceAreaService.update(ctx(), area.id, {
      points: bigger,
      name: 'أ — موسعة',
    });
    expect(edited.points).toEqual(bigger);
    expect(edited.name).toBe('أ — موسعة');
    expect(world.audit[0]?.action).toBe('update');
    expect(world.audit[0]?.changes.map((c) => c.field).sort()).toEqual(['name', 'points']);
  });

  it('records pausing an area as a status change', async () => {
    const area = await attendanceAreaService.create(ctx(), {
      shape: 'polygon',
      name: 'أ',
      points: SQUARE,
    });
    world.audit = [];
    const paused = await attendanceAreaService.update(ctx(), area.id, { isActive: false });
    expect(paused.isActive).toBe(false);
    expect(world.audit).toHaveLength(1);
    expect(world.audit[0]?.action).toBe('statusChange');
  });

  it('refuses turning a circle into an outline, and leaves it as it was', async () => {
    const area = await attendanceAreaService.create(ctx(), {
      shape: 'circle',
      name: 'ب',
      center: { lat: 29.96, lng: 31.25 },
      radiusMeters: 100,
    });
    expect(
      await validationCodes(attendanceAreaService.update(ctx(), area.id, { points: SQUARE })),
    ).toEqual(['NOT_A_POLYGON']);
    expect(world.areas[0]?.['points']).toEqual([]);
  });

  it('writes nothing to the audit when an edit changes nothing', async () => {
    const area = await attendanceAreaService.create(ctx(), {
      shape: 'polygon',
      name: 'أ',
      points: SQUARE,
    });
    world.audit = [];
    await attendanceAreaService.update(ctx(), area.id, { name: 'أ' });
    expect(world.audit).toEqual([]);
  });

  it('names the editor who last saved it', async () => {
    const area = await attendanceAreaService.create(ctx(), {
      shape: 'polygon',
      name: 'أ',
      points: SQUARE,
    });
    const other = new Types.ObjectId().toString();
    world.names.set(other, 'مسؤول آخر');
    const edited = await attendanceAreaService.update(ctx(other), area.id, { note: 'البوابة' });
    expect(edited.updatedByName).toBe('مسؤول آخر');
  });

  it('removes an area softly, audits it, and drops it from the list', async () => {
    const area = await attendanceAreaService.create(ctx(), {
      shape: 'polygon',
      name: 'أ',
      points: SQUARE,
    });
    world.audit = [];
    await attendanceAreaService.remove(ctx(), area.id);
    expect((world.areas[0] as Row)['isDeleted']).toBe(true);
    expect(world.audit[0]).toMatchObject({ action: 'delete' });
    expect(await attendanceAreaService.list(ctx())).toEqual([]);
  });
});
