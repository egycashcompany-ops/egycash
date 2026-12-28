// What the module's documents share in telling people of themselves (`notices.ts`): the key one stop on
// a chain is told under, and who hears that nobody can decide a document — the override's holders of
// the audience its rungs left choose, who can open it, less those whom no override lets decide it. The
// permission service is mocked; who holds a key at a scope is the integration suite's.
import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const holders = vi.hoisted(() => vi.fn());
vi.mock('../../../platform/rbac', () => ({
  rbacService: { listUserIdsWithPermission: holders },
}));

const { centralHolders, stopKey, stuckReaders } = await import('./notices');

const BRANCH = '64a0000000000000000000b1';
const [VIEW, APPROVE] = ['some.view', 'some.approve'];

/** Who holds `key` at a scope, as `key scope branch`. */
const holding = (held: Record<string, string[]>): void => {
  holders.mockImplementation((key: string, scope: string, branchId = '') =>
    Promise.resolve(held[[key, scope, branchId].filter((part) => part !== '').join(' ')] ?? []),
  );
};

beforeEach(() => {
  holders.mockReset();
});

describe('the key a stop is told under (P2 plan §11.2)', () => {
  const doc = { _id: new Types.ObjectId('64a0000000000000000000f1') };
  const at = (firstUnsettled: number, cairoDay: string, template = 'some.stuck') =>
    stopKey(template, doc, { firstUnsettled, cairoDay });

  it('names the template, the document, the rung it stopped at and the Cairo day, and parts any two that differ in one', () => {
    expect(at(1, '2026-12-24')).toBe('some.stuck:64a0000000000000000000f1:1:2026-12-24');
    expect(
      new Set([
        at(1, '2026-12-24'),
        at(2, '2026-12-24'),
        at(1, '2026-12-25'),
        at(1, '2026-12-24', 'some.reminder'),
        stopKey(
          'some.stuck',
          { _id: new Types.ObjectId('64a0000000000000000000f2') },
          { firstUnsettled: 1, cairoDay: '2026-12-24' },
        ),
      ]).size,
    ).toBe(5);
  });
});

describe('who hears that nobody can decide a document (PRQ-2 (b))', () => {
  it('the override’s holders of the whole company who hold one of its reads there, less the barred', async () => {
    holding({
      'approval.override organization': ['viewer', 'approver', 'blind', 'barred'],
      [`${VIEW} organization`]: ['viewer', 'barred', 'no override'],
      [`${APPROVE} organization`]: ['approver'],
      // A narrower audience is never asked for.
      [`approval.override branch ${BRANCH}`]: ['of the branch'],
      [`${VIEW} branch ${BRANCH}`]: ['of the branch', 'blind'],
    });
    expect(await stuckReaders({ scope: 'organization' }, [VIEW, APPROVE], ['barred'])).toEqual([
      'viewer',
      'approver',
    ]);
  });

  it('those of its branch, when its rungs left are the branch’s', async () => {
    holding({
      'approval.override organization': ['of the company'],
      [`${VIEW} organization`]: ['of the company'],
      [`approval.override branch ${BRANCH}`]: ['of the branch', 'blind'],
      [`${VIEW} branch ${BRANCH}`]: ['of the branch'],
    });
    expect(await stuckReaders({ scope: 'branch', branchId: BRANCH }, [VIEW, APPROVE], [])).toEqual([
      'of the branch',
    ]);
  });
});

describe('whom a step of central buying tells (OD-22 A)', () => {
  it('the key’s holders of the whole company who hold one of its reads over its branch', async () => {
    holding({
      'some.issue organization': ['viewer', 'approver', 'blind'],
      [`some.issue branch ${BRANCH}`]: ['of the branch'],
      [`${VIEW} branch ${BRANCH}`]: ['viewer', 'of the branch'],
      [`${APPROVE} branch ${BRANCH}`]: ['approver'],
      [`${VIEW} organization`]: ['blind'],
    });
    expect(await centralHolders('some.issue', [VIEW, APPROVE], new Types.ObjectId(BRANCH))).toEqual(
      ['viewer', 'approver'],
    );
  });
});
