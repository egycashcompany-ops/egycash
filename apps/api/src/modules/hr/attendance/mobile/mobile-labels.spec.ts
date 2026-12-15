// What HR's phone check-in screens print beside a row (D13): the person and the HR user, read once
// per page, in the reader's language.
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { employeeRefsOf, userNamesOf } from './mobile-labels';

const world = vi.hoisted(() => ({
  employees: [] as Record<string, unknown>[],
  departments: [] as Record<string, unknown>[],
  profiles: [] as { userId: string; displayName: { ar: string; en: string } }[],
  calls: { employees: 0, departments: 0, profiles: 0 },
  /** The projection the employee read asked for. */
  fields: null as string | null,
}));

/**
 * A row as the database answers a projected read: `_id` and the paths asked for, nothing else. A
 * field the projection leaves out comes back missing, and the printed refs below show it.
 */
const projected = vi.hoisted(
  () =>
    (doc: Record<string, unknown>, fields: string): Record<string, unknown> => {
      const out: Record<string, unknown> = { _id: doc['_id'] };
      for (const path of fields.split(' ')) {
        const [head, leaf] = path.split('.') as [string, string | undefined];
        if (leaf === undefined) {
          if (head in doc) out[head] = doc[head];
          continue;
        }
        const from = doc[head] as Record<string, unknown> | undefined;
        if (from === undefined || !(leaf in from)) continue;
        out[head] = { ...(out[head] as Record<string, unknown> | undefined), [leaf]: from[leaf] };
      }
      return out;
    },
);

vi.mock('../../employee-management/employees', () => ({
  employeeRepository: {
    findLabelsByIdsSystem: async (ids: readonly string[], fields: string) => {
      world.calls.employees += 1;
      world.fields = fields;
      return world.employees
        .filter((e) => ids.includes(String(e['_id'])))
        .map((e) => projected(e, fields));
    },
  },
}));
vi.mock('../../../../platform/organization', () => ({
  departmentRepository: {
    findByIdsSystem: async (ids: readonly string[]) => {
      world.calls.departments += 1;
      return world.departments.filter((d) => ids.includes(String(d['_id'])));
    },
  },
}));
vi.mock('../../../../platform/directory', () => ({
  directoryProfileService: {
    resolve: async (ids: readonly string[]) => {
      world.calls.profiles += 1;
      return new Map(
        world.profiles.filter((p) => ids.includes(p.userId)).map((p) => [p.userId, p]),
      );
    },
  },
}));

const security = new Types.ObjectId();
const ahmed = new Types.ObjectId();
const mona = new Types.ObjectId();

beforeEach(() => {
  world.calls = { employees: 0, departments: 0, profiles: 0 };
  world.fields = null;
  world.departments = [{ _id: security, name: { ar: 'الأمن', en: 'Security' } }];
  world.employees = [
    {
      _id: ahmed,
      code: '0910004',
      departmentId: security,
      personal: { fullNameAr: 'أحمد علي', fullNameEn: 'Ahmed Ali' },
    },
    {
      _id: mona,
      code: '0910007',
      departmentId: new Types.ObjectId(),
      personal: { fullNameAr: 'منى سمير', fullNameEn: null },
    },
  ];
  world.profiles = [];
});

describe('employeeRefsOf', () => {
  it('reads every person on the page, and their departments, once each', async () => {
    const refs = await employeeRefsOf([String(ahmed), String(mona), String(ahmed)], 'ar');
    expect(world.calls).toMatchObject({ employees: 1, departments: 1 });
    expect(refs.get(String(ahmed))).toEqual({
      id: String(ahmed),
      code: '0910004',
      fullNameAr: 'أحمد علي',
      fullNameEn: 'Ahmed Ali',
      department: 'الأمن',
    });
    // A department this read cannot resolve is no department, not a blank one.
    expect(refs.get(String(mona))?.department).toBeNull();
  });

  it('asks for the four fields a ref prints, not the whole employee record', async () => {
    await employeeRefsOf([String(ahmed)], 'ar');
    expect(world.fields?.split(' ').sort()).toEqual([
      'code',
      'departmentId',
      'personal.fullNameAr',
      'personal.fullNameEn',
    ]);
  });

  it('names the department in the reader’s language', async () => {
    const refs = await employeeRefsOf([String(ahmed)], 'en');
    expect(refs.get(String(ahmed))?.department).toBe('Security');
  });

  it('reads nothing for an empty page', async () => {
    expect(await employeeRefsOf([], 'ar')).toEqual(new Map());
    expect(world.calls).toEqual({ employees: 0, departments: 0, profiles: 0 });
  });
});

describe('userNamesOf', () => {
  it('names each user once, in the reader’s language, Arabic when English is blank', async () => {
    world.profiles = [
      { userId: 'u1', displayName: { ar: 'مسؤول الموارد', en: 'HR Officer' } },
      { userId: 'u2', displayName: { ar: 'منى سمير', en: '' } },
    ];
    const names = await userNamesOf(['u1', null, 'u2', 'u1'], 'en');
    expect(world.calls.profiles).toBe(1);
    expect([...names.entries()]).toEqual([
      ['u1', 'HR Officer'],
      ['u2', 'منى سمير'],
    ]);
  });

  it('leaves out a user with no recorded name, and reads nothing for no users', async () => {
    world.profiles = [{ userId: 'u3', displayName: { ar: '', en: '' } }];
    expect(await userNamesOf(['u3'], 'ar')).toEqual(new Map());
    world.calls.profiles = 0;
    expect(await userNamesOf([null], 'ar')).toEqual(new Map());
    expect(world.calls.profiles).toBe(0);
  });
});
