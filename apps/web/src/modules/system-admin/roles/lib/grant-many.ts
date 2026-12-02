// "Grant this role to these accounts", as a sequence of single grants — «منح الدور لمستخدمين».
//
// The same decision as revoking everyone (`revoke-all`, R1): there is no bulk endpoint. Each grant
// is independently authorized (the target read through the granter's own scope, the S-guards on
// keys and scope), independently audited, and independently REFUSED — an account with no branch
// for a branch-scoped grant, a grant that already exists (409), an account out of reach (404). A
// bulk call would have to re-implement all of that and report one outcome for many decisions; a
// partial result here is not a broken state, it is exactly the grants that could be made.
//
// Pure apart from the two calls it is handed, so the loop and its bookkeeping are tested directly.

/** What the grant sends for every account — the `CreateRoleAssignment` body minus `userId`. */
export interface GrantTarget {
  userId: string;
}

export interface GrantRefusal {
  userId: string;
  /** The refusal as the screen words it (`errorMessage`), never a raw server string. */
  reason: string;
}

export interface GrantManyResult {
  granted: string[];
  refused: GrantRefusal[];
}

/**
 * Grant to each account in order, one call at a time, and report every outcome.
 *
 * Sequential on purpose: each grant invalidates the holder's cached permissions on the server, and
 * a burst of parallel writes against one role is the shape that made the office wait on 2026-11-25.
 * `onProgress` is told after each account, so the dialog can say «3 من 10» while it works.
 */
export const grantToEach = async (
  targets: readonly GrantTarget[],
  grantOne: (userId: string) => Promise<unknown>,
  describe: (error: unknown) => string,
  onProgress?: (done: number, total: number) => void,
): Promise<GrantManyResult> => {
  const granted: string[] = [];
  const refused: GrantRefusal[] = [];
  // An account picked twice is granted once: the second call's answer (409) is already known.
  const unique = [...new Map(targets.map((target) => [target.userId, target])).values()];
  for (const [index, target] of unique.entries()) {
    try {
      await grantOne(target.userId);
      granted.push(target.userId);
    } catch (error) {
      refused.push({ userId: target.userId, reason: describe(error) });
    }
    onProgress?.(index + 1, unique.length);
  }
  return { granted, refused };
};

/** The placement a hierarchical scope resolves against (the server's `resolvePlacement`). */
const PLACEMENT_OF: Readonly<Partial<Record<string, 'branchId' | 'departmentId' | 'sectionId'>>> = {
  branch: 'branchId',
  department: 'departmentId',
  section: 'sectionId',
};

/**
 * Which placement an account lacks for this grant, or `null` when it can be granted.
 *
 * A branch, department or section grant resolves to the account's OWN unit at that level, and the
 * server refuses the grant when there is none. Naming the company-wide department
 * (`departmentCatalogId`) is the one way a department grant needs no home department. Saying it on
 * the row before the press is cheaper than a refusal per account after it.
 */
export const missingPlacementFor = (
  organization: { branchId: string | null; departmentId: string | null; sectionId: string | null },
  scope: string,
  namesDepartment: boolean,
): 'branchId' | 'departmentId' | 'sectionId' | null => {
  const needed = PLACEMENT_OF[scope];
  if (needed === undefined) return null;
  if (scope === 'department' && namesDepartment) return null;
  return organization[needed] === null ? needed : null;
};
