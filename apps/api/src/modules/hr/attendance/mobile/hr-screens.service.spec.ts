// HR's two review screens over the phone check-in (D13): the registered phones — the list and the
// one action, «حذف الموبايل» — and the refused attempts.
//
// NO APPROVAL: a phone is the person's the moment they register it, so HR lists and removes, and
// nothing else. Driven against in-memory stand-ins for the phones, the attempts, the employee
// registry (its search), the people and the users, so what a page shows and what a removal leaves
// are visible.
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorCodes, type MobileDeviceEmployeeRef } from '@ecms/contracts';
import { AppError } from '../../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../../shared/types';
import { mobileDeviceService } from './mobile-device.service';
import { punchAttemptService, toRefusedPunchAttemptDto } from './punch-attempt.service';

const world = vi.hoisted(() => ({
  devices: [] as Record<string, unknown>[],
  attempts: [] as Record<string, unknown>[],
  /** What the employee registry's search answers, by term. */
  searches: new Map<string, string[]>(),
  searched: [] as string[],
  listed: [] as { filter: Record<string, unknown>; scope: unknown }[],
  refs: new Map<string, unknown>(),
  names: new Map<string, string>(),
  audit: [] as { entityRef: Record<string, string>; action: string; changes: unknown[] }[],
}));

vi.mock('./mobile-device.repository', async () => {
  const { NotFoundError } = await import('../../../../shared/errors');
  const { Types: T } = await import('mongoose');
  return {
    mobileDeviceRepository: {
      listFiltered: async (
        filter: { status?: string; employeeId?: string; employeeIds?: readonly string[] },
        page: { page: number; pageSize: number },
        scope: unknown,
      ) => {
        world.listed.push({ filter, scope });
        const items = world.devices.filter(
          (d) =>
            (filter.status === undefined || d['status'] === filter.status) &&
            (filter.employeeId === undefined || String(d['employeeId']) === filter.employeeId) &&
            (filter.employeeIds === undefined ||
              filter.employeeIds.includes(String(d['employeeId']))),
        );
        return {
          items,
          meta: {
            page: page.page,
            pageSize: page.pageSize,
            totalItems: items.length,
            totalPages: 1,
          },
        };
      },
      getById: async (id: string, scope: { outOfReach?: boolean } | undefined) => {
        const row = world.devices.find((d) => String(d['_id']) === id);
        if (row === undefined || scope?.outOfReach === true) throw new NotFoundError();
        return { ...row };
      },
      revoke: async (id: string, input: { by: string; reason: string; at: Date }) => {
        const row = world.devices.find((d) => String(d['_id']) === id && d['status'] === 'active');
        if (row === undefined) return null;
        Object.assign(row, {
          status: 'revoked',
          revokedAt: input.at,
          revokedBy: new T.ObjectId(input.by),
          reason: input.reason,
        });
        return { ...row };
      },
    },
  };
});
vi.mock('./punch-attempt.repository', () => ({
  punchAttemptRepository: {
    listFiltered: async (_query: unknown, scope: unknown) => {
      world.listed.push({ filter: {}, scope });
      return {
        items: world.attempts,
        meta: { page: 1, pageSize: 25, totalItems: world.attempts.length, totalPages: 1 },
      };
    },
  },
}));
vi.mock('../../employee-management/employees', () => ({
  employeeRepository: {
    idsMatchingSearchSystem: async (term: string) => {
      world.searched.push(term);
      return world.searches.get(term) ?? [];
    },
  },
}));
vi.mock('./mobile-labels', () => ({
  employeeRefsOf: async (ids: readonly string[]) =>
    new Map(
      ids.flatMap((id) => {
        const ref = world.refs.get(id);
        return ref === undefined ? [] : [[id, ref] as const];
      }),
    ),
  unknownEmployeeRef: (id: string) => ({
    id,
    code: '',
    fullNameAr: '',
    fullNameEn: null,
    department: null,
  }),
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
const ctx: AuthContext = {
  userId: HR,
  sessionId: 'session-hr',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'ar',
  permissions: {
    'attendanceMobileDevice.view': 'branch',
    'attendanceMobileDevice.revoke': 'branch',
  },
  permissionVersion: 1,
  isPrivileged: false,
};
const SCOPE = { scope: 'branch', userId: HR, branchId: 'b1' } as unknown as ScopeSelector;
const OUT_OF_REACH = { ...SCOPE, outOfReach: true } as unknown as ScopeSelector;

const ahmed = new Types.ObjectId();
const mona = new Types.ObjectId();
const refOf = (id: Types.ObjectId, code: string, name: string): MobileDeviceEmployeeRef => ({
  id: String(id),
  code,
  fullNameAr: name,
  fullNameEn: null,
  department: 'الأمن',
});

const phone = (employeeId: Types.ObjectId, status: 'active' | 'revoked') => ({
  _id: new Types.ObjectId(),
  employeeId,
  userId: new Types.ObjectId(),
  employeeBranchId: new Types.ObjectId(),
  status,
  keyId: 'k'.repeat(20),
  credentialId: 'c'.repeat(20),
  label: 'Samsung SM-A546E · Chrome 131',
  platform: 'android',
  registeredAt: new Date('2026-11-29T08:00:00.000Z'),
  lastPunchAt: status === 'active' ? new Date('2026-11-30T06:01:00.000Z') : null,
  revokedAt: null,
  revokedBy: null,
  reason: null,
});

const failure = async (run: Promise<unknown>): Promise<AppError> => {
  const error = await run.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
};

beforeEach(() => {
  world.devices = [];
  world.attempts = [];
  world.searches = new Map();
  world.searched = [];
  world.listed = [];
  world.refs = new Map([
    [String(ahmed), refOf(ahmed, '0910004', 'أحمد علي')],
    [String(mona), refOf(mona, '0910007', 'منى سمير')],
  ]);
  world.names = new Map([[HR, 'مسؤول الموارد']]);
  world.audit = [];
});

describe('the registered phones list', () => {
  it('answers each phone with its person, newest first as the repository orders them', async () => {
    world.devices = [phone(ahmed, 'active')];
    const page = await mobileDeviceService.list(
      ctx,
      { page: 1, pageSize: 25, sortDir: 'desc', status: 'active' },
      SCOPE,
    );
    expect(page.items).toEqual([
      {
        id: String(world.devices[0]?.['_id']),
        employee: refOf(ahmed, '0910004', 'أحمد علي'),
        status: 'active',
        label: 'Samsung SM-A546E · Chrome 131',
        platform: 'android',
        registeredAt: '2026-11-29T08:00:00.000Z',
        lastPunchAt: '2026-11-30T06:01:00.000Z',
        revokedAt: null,
        revokedByName: null,
        reason: null,
      },
    ]);
    // The reader's scope reaches the repository untouched — reach follows the person there.
    expect(world.listed[0]?.scope).toBe(SCOPE);
  });

  it('resolves a search to the people it names, and narrows the phones to theirs', async () => {
    world.devices = [phone(ahmed, 'active'), phone(mona, 'active')];
    world.searches.set('منى', [String(mona)]);
    const page = await mobileDeviceService.list(
      ctx,
      { page: 1, pageSize: 25, sortDir: 'desc', q: 'منى' },
      SCOPE,
    );
    expect(world.searched).toEqual(['منى']);
    expect(page.items.map((d) => d.employee.code)).toEqual(['0910007']);
  });

  it('matches nobody when the search names nobody — never everybody', async () => {
    world.devices = [phone(ahmed, 'active')];
    const page = await mobileDeviceService.list(
      ctx,
      { page: 1, pageSize: 25, sortDir: 'desc', q: 'لا أحد' },
      SCOPE,
    );
    expect(world.listed[0]?.filter['employeeIds']).toEqual([]);
    expect(page.items).toEqual([]);
  });

  it('does not search at all without a term', async () => {
    await mobileDeviceService.list(ctx, { page: 1, pageSize: 25, sortDir: 'desc', q: '' }, SCOPE);
    expect(world.searched).toEqual([]);
    expect(world.listed[0]?.filter).not.toHaveProperty('employeeIds');
  });

  it('still shows a phone whose person this read cannot resolve', async () => {
    const ghost = new Types.ObjectId();
    world.devices = [phone(ghost, 'active')];
    const page = await mobileDeviceService.list(
      ctx,
      { page: 1, pageSize: 25, sortDir: 'desc' },
      SCOPE,
    );
    expect(page.items[0]?.employee).toEqual({
      id: String(ghost),
      code: '',
      fullNameAr: '',
      fullNameEn: null,
      department: null,
    });
  });
});

describe('«حذف الموبايل» — HR removes a registered phone', () => {
  it('removes it with HR’s reason, names who did, and audits a status change', async () => {
    world.devices = [phone(ahmed, 'active')];
    const id = String(world.devices[0]?.['_id']);
    const removed = await mobileDeviceService.revoke(ctx, id, { reason: 'موبايل جديد' }, SCOPE);
    expect(removed).toMatchObject({
      id,
      status: 'revoked',
      reason: 'موبايل جديد',
      revokedByName: 'مسؤول الموارد',
    });
    expect(removed.revokedAt).not.toBeNull();
    expect(world.audit).toEqual([
      {
        entityRef: { moduleId: 'hr', entityType: 'attendanceMobileDevice', entityId: id },
        action: 'statusChange',
        changes: [
          { field: 'status', old: 'active', new: 'revoked' },
          { field: 'reason', old: null, new: 'موبايل جديد' },
        ],
      },
    ]);
  });

  it('refuses to remove a phone twice (409), and audits nothing the second time', async () => {
    world.devices = [phone(ahmed, 'revoked')];
    const id = String(world.devices[0]?.['_id']);
    const error = await failure(mobileDeviceService.revoke(ctx, id, { reason: 'x' }, SCOPE));
    expect(error.httpStatus).toBe(409);
    expect(world.audit).toEqual([]);
  });

  it('answers 409 when another HR click removed it between the read and the write', async () => {
    world.devices = [phone(ahmed, 'active')];
    const row = world.devices[0] as Record<string, unknown>;
    const id = String(row['_id']);
    // The read (synchronous up to its first await) sees it active; by the write, someone else
    // has removed it.
    const removing = mobileDeviceService.revoke(ctx, id, { reason: 'x' }, SCOPE);
    row['status'] = 'revoked';
    const error = await failure(removing);
    expect(error.httpStatus).toBe(409);
    expect(world.audit).toEqual([]);
  });

  it('cannot reach a phone outside the reader’s reach (404)', async () => {
    world.devices = [phone(ahmed, 'active')];
    const id = String(world.devices[0]?.['_id']);
    const error = await failure(mobileDeviceService.revoke(ctx, id, { reason: 'x' }, OUT_OF_REACH));
    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(world.devices[0]?.['status']).toBe('active');
  });
});

describe('the refused attempts review', () => {
  it('answers each attempt with its person, the position and the nearest area — no key, no user-agent', async () => {
    const areaId = new Types.ObjectId();
    world.attempts = [
      {
        _id: new Types.ObjectId(),
        employeeId: ahmed,
        at: new Date('2026-11-30T06:00:00.000Z'),
        kind: 'in',
        reason: 'outsideAreas',
        position: {
          lat: 30.05,
          lng: 31.24,
          accuracyMeters: 12,
          fixedAt: new Date('2026-11-30T05:59:50.000Z'),
        },
        nearestArea: { id: areaId, name: 'المقر الرئيسي', distanceMeters: 340 },
        deviceId: new Types.ObjectId(),
        deviceLabel: 'iPhone · Safari 18',
        keyId: 'k'.repeat(20),
        ip: '41.1.2.3',
        userAgent: 'Mozilla/5.0 (iPhone)',
      },
    ];
    const page = await punchAttemptService.list(
      ctx,
      { page: 1, pageSize: 25, sortDir: 'desc' },
      SCOPE,
    );
    expect(page.items).toEqual([
      {
        id: String(world.attempts[0]?.['_id']),
        at: '2026-11-30T06:00:00.000Z',
        employee: refOf(ahmed, '0910004', 'أحمد علي'),
        kind: 'in',
        reason: 'outsideAreas',
        position: { lat: 30.05, lng: 31.24, accuracyMeters: 12 },
        nearestArea: { id: String(areaId), name: 'المقر الرئيسي', distanceMeters: 340 },
        deviceLabel: 'iPhone · Safari 18',
        ip: '41.1.2.3',
      },
    ]);
    expect(world.listed[0]?.scope).toBe(SCOPE);
  });

  it('answers an attempt the phone reported without a position', () => {
    const dto = toRefusedPunchAttemptDto(
      {
        _id: new Types.ObjectId(),
        employeeId: ahmed,
        at: new Date('2026-11-30T06:00:00.000Z'),
        kind: 'out',
        reason: 'locationDenied',
        position: null,
        nearestArea: null,
        deviceId: null,
        deviceLabel: null,
        keyId: null,
        ip: null,
        userAgent: null,
      } as never,
      refOf(ahmed, '0910004', 'أحمد علي'),
    );
    expect(dto).toMatchObject({ position: null, nearestArea: null, deviceLabel: null, ip: null });
  });
});
