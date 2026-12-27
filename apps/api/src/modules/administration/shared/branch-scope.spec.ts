// The shared fail-closed rule asked of another field than `branchId` (design §7.10; P5.6b): an order's
// line by the branch it is delivered to. Every reach answers as the shared rule does, each part of it on
// the field that is named, and a reach that covers nothing is refused on the document itself, where the
// field that is named could be one it does not have. The rule itself is
// `shared/base/branch-scope.spec.ts`'s.
import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { branchScopeMatch } from '../../../shared/base/branch-scope';
import { NEVER_MATCH } from '../../../shared/base/org-scope-match';
import { type ScopeSelector } from '../../../shared/types';
import { branchScopeMatchOn } from './branch-scope';

const [ALEX, TANTA, GIZA] = [
  '64a000000000000000000001',
  '64a000000000000000000002',
  '64a000000000000000000003',
];
const DEPT = '64a0000000000000000000d1';
const FIELD = 'lines.deliveryBranchId';

const selector = (over: Partial<ScopeSelector>): ScopeSelector => ({
  scope: 'branch',
  userId: '64a0000000000000000000aa',
  branchId: ALEX,
  departmentId: DEPT,
  sectionId: '64a0000000000000000000e1',
  ...over,
});
const oid = (id: string) => new Types.ObjectId(id);
const copyIn = (branchId: string) => ({ departmentIds: [DEPT], departmentBranchIds: [branchId] });

describe('branchScopeMatchOn', () => {
  it.each<[string, Partial<ScopeSelector>, Record<string, unknown>]>([
    ['the company', { scope: 'organization' }, {}],
    ['one branch', {}, { [FIELD]: oid(ALEX) }],
    [
      'several branches',
      { branchIds: [ALEX, TANTA] },
      { [FIELD]: { $in: [oid(ALEX), oid(TANTA)] } },
    ],
    [
      'the branch of a department',
      { scope: 'department', ...copyIn(TANTA) },
      { [FIELD]: { $in: [oid(TANTA)] } },
    ],
    [
      'whole branches and the branch of a department beside them',
      { branchIds: [ALEX, GIZA], ...copyIn(TANTA) },
      {
        $or: [{ [FIELD]: { $in: [oid(ALEX), oid(GIZA)] } }, { [FIELD]: { $in: [oid(TANTA)] } }],
      },
    ],
    ['the home of a section', { scope: 'section' }, { [FIELD]: oid(ALEX) }],
  ])('%s is asked of the field that is named, and of no other', (_, over, match) => {
    expect(branchScopeMatchOn(selector(over), FIELD)).toEqual(match);
    // The shared rule moved, and nothing else said.
    expect(branchScopeMatchOn(selector(over), 'branchId')).toEqual(
      branchScopeMatch(selector(over)),
    );
  });

  it.each<[string, Partial<ScopeSelector>]>([
    ['their own records', { scope: 'own' }],
    ['a branch, for whoever is placed in none', { branchId: null }],
    [
      'a department that no branch is known of',
      { scope: 'department', departmentIds: [DEPT], departmentBranchIds: [] },
    ],
  ])('a reach over %s covers nothing, and is refused on the document’s own id', (_, over) => {
    expect(branchScopeMatchOn(selector(over), FIELD)).toEqual({ ...NEVER_MATCH });
  });
});
