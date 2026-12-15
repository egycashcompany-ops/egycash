// The UI→API seam, checked against the API itself.
//
// This suite exists because of the one class of bug nothing else here catches. The integration
// tests prove the backend works; the component tests prove the screens render. What neither proves
// is that the screens call the endpoints the backend actually serves — a typo in a path, a wrong
// verb, or a sort field the API rejects all typecheck, lint and render perfectly, and fail only
// when a real administrator clicks the button.
//
// It matters more for this module than for any other, because System Administration adds NO
// backend: every call it makes is to an endpoint that already exists and is owned elsewhere. A
// source-level check is the whole safety net, and it needs no database, no server and no network.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const API_SRC = resolve(HERE, '../../../../api/src');

const read = (path: string): string => readFileSync(resolve(API_SRC, path), 'utf8');

const CLIENT = readFileSync(resolve(HERE, 'users/api/user-api.ts'), 'utf8');
const QUERIES = readFileSync(resolve(HERE, 'users/api/user-queries.ts'), 'utf8');
const LIST_PAGE = readFileSync(resolve(HERE, 'users/pages/UsersListPage.tsx'), 'utf8');
const FORM = readFileSync(resolve(HERE, 'users/components/UserFormDialog.tsx'), 'utf8');
const ROLE_CLIENT = readFileSync(resolve(HERE, 'roles/api/role-api.ts'), 'utf8');
const ROLES_LIST_PAGE = readFileSync(resolve(HERE, 'roles/pages/RolesListPage.tsx'), 'utf8');
const ROLE_DETAIL_PAGE = readFileSync(resolve(HERE, 'roles/pages/RoleDetailPage.tsx'), 'utf8');
const USER_ROLES_TAB = readFileSync(resolve(HERE, 'roles/components/UserRolesTab.tsx'), 'utf8');
const RBAC_ROUTES = read('platform/rbac/rbac.routes.ts');
const QUERIES_ROLES = readFileSync(resolve(HERE, 'roles/api/role-queries.ts'), 'utf8');
const RBAC_SERVICE = read('platform/rbac/rbac.service.ts');
const RBAC_CONTRACT = readFileSync(
  resolve(HERE, '../../../../../packages/contracts/src/platform/rbac.ts'),
  'utf8',
);
const USERS_CONTRACT = readFileSync(
  resolve(HERE, '../../../../../packages/contracts/src/platform/users.ts'),
  'utf8',
);
const USER_ROUTES = read('platform/users/user.routes.ts');
const EMPLOYEE_ROUTES = read('modules/hr/employee-management/employees/employee.routes.ts');
const AUDIT_ROUTES = read('platform/audit/audit.routes.ts');
const USER_SERVICE = read('platform/users/user.service.ts');
const APP = read('app.ts');

/** The verb+path pairs a router declares, e.g. `post /:id/status`. */
const declared = (routes: string): Set<string> => {
  const found = new Set<string>();
  for (const match of routes.matchAll(/router\.(get|post|patch|delete)\(\s*'([^']+)'/g)) {
    found.add(`${match[1]} ${match[2]}`);
  }
  return found;
};

describe('every endpoint the System Administration client calls exists on the API', () => {
  const userEndpoints = declared(USER_ROUTES);
  const auditEndpoints = declared(AUDIT_ROUTES);

  it('mounts the routers the client targets', () => {
    for (const prefix of ["'/platform/users'", "'/platform/timeline'"]) {
      expect(APP, `app.ts does not mount ${prefix}`).toContain(prefix);
    }
  });

  it.each([
    ['get', '/'],
    ['get', '/:id'],
    ['post', '/:id/status'],
    ['post', '/:id/reset-password'],
    ['post', '/:id/credentials/resend'],
    // P9-A — the one endpoint this module added, pinned like every endpoint it borrows.
    ['post', '/:id/setup-link'],
    ['post', '/:id/totp/reset'],
    ['post', '/:id/totp/require'],
    ['delete', '/:id/sessions'],
    ['post', '/'],
    ['patch', '/:id'],
    ['post', '/:id/unlock'],
  ])('serves %s /platform/users%s', (verb, path) => {
    expect(userEndpoints).toContain(`${verb} ${path}`);
  });

  it('serves the timeline the activity tab reads', () => {
    expect(auditEndpoints).toContain('get /');
    expect(CLIENT).toContain('/platform/timeline');
  });

  // A path typed into the client that no router declares would 404 at runtime only.
  it('calls no /platform/users path the router does not declare', () => {
    const called = [...CLIENT.matchAll(/`\/platform\/users(\/[^`$]*)?/g)].flatMap((m) => {
      const raw = m[1];
      if (raw === undefined || raw === '') return [];
      // `${id}` in the template stands for the router's `:id` segment.
      return [raw.replace(/\/\$\{id\}/, '/:id')];
    });
    const unknown = called.filter(
      (path) => ![...userEndpoints].some((endpoint) => endpoint.endsWith(` ${path}`)),
    );
    expect(unknown, 'client calls an endpoint the API does not declare').toEqual([]);
  });
});

describe('the client stays inside what the API accepts', () => {
  // `BaseRepository.list` silently falls back to `createdAt` for an undeclared sort field, so a
  // sortable column the API cannot sort by looks interactive and does nothing.
  it('marks a column sortable only when the users service declares that sort field', () => {
    const declaredSorts = new Set(
      (/sortableFields: \[([^\]]+)\]/.exec(USER_SERVICE)?.[1] ?? '')
        .split(',')
        .map((s) => s.trim().replace(/'/g, '')),
    );
    const sortableColumns = [...LIST_PAGE.matchAll(/key: '([a-zA-Z]+)',\s*\n\s*header:[^\n]*\n\s*sortable: true/g)]
      .flatMap((m) => (m[1] === undefined ? [] : [m[1]]));
    expect(sortableColumns.length, 'the scan itself must not match nothing').toBeGreaterThan(0);
    for (const key of sortableColumns) {
      expect(declaredSorts, `${key} is not a sortable field on the API`).toContain(key);
    }
  });

  // `ListUsersQuerySchema` is `.strict()`, so a filter the client invents is a 400 at the boundary
  // rather than an ignored parameter. This scans what the page actually sends.
  it('sends only query keys the users list schema accepts', () => {
    const block =
      /useMemo<SystemUserListParams>\(([\s\S]*?)\n {4}\[paramsKey[^\]\n]*\],/.exec(LIST_PAGE)?.[1] ?? '';
    // Four ways a key reaches the object: `k,` · `k: v` · `...(cond ? {} : { k })` ·
    // `...(cond ? {} : { k: v })`.
    const sent = [
      /^ {6}([a-zA-Z]+),$/gm,
      /^ {6}([a-zA-Z]+):/gm,
      /\{ ([a-zA-Z]+) \}\)/g,
      /\{ ([a-zA-Z]+): [a-zA-Z]+ \}\)/g,
    ].flatMap(
      (pattern) => [...block.matchAll(pattern)].flatMap((m) => (m[1] === undefined ? [] : [m[1]])),
    );
    expect(sent, 'the scan itself must not match nothing').toContain('branchId');
    // The placement and role filters reach the request too, and the schema must name them.
    for (const key of ['departmentId', 'jobTitleId', 'roleId']) expect(sent).toContain(key);
    const schema = /ListUsersQuerySchema = PaginationQuerySchema\.extend\(\{([\s\S]*?)\}\)/.exec(
      USERS_CONTRACT,
    )?.[1];
    for (const key of new Set(sent)) {
      // The four pagination keys come from the shared envelope every list query extends.
      if (['page', 'pageSize', 'sortBy', 'sortDir'].includes(key)) continue;
      expect(schema, `${key} is not accepted by ListUsersQuery`).toContain(`${key}:`);
    }
  });

  // Every filter belongs in the URL, so a support conversation can link to the exact view — and so
  // the back button works. A filter held in component state alone would be invisible to both.
  it('reads every filter from the URL, and resets the page when one changes', () => {
    for (const [param, reader] of [
      ['search', "sp.get('q')"],
      ['status', "sp.get('status')"],
      ['branch', "sp.get('branch')"],
      ['department', "sp.get('dept')"],
      ['job title', "readList(sp, 'job')"],
      ['role', "readList(sp, 'role')"],
    ] as const) {
      expect(LIST_PAGE, `${param} is not URL-synced`).toContain(reader);
    }
    // `patch` clears `page` unless the caller is paging; each filter goes through it. The branch
    // writes the departments it keeps in the same patch (a branch change prunes them).
    expect(LIST_PAGE).toContain('patch({ branch: next, dept:');
    expect(LIST_PAGE).toMatch(/if \(resetPage && !\('page' in updates\)\) next\.delete\('page'\);/);
  });

  // ADR-019 rule 5. The list is paginated by the server; a client that asked for a bigger page to
  // avoid paging is the exact pattern the ADR forbids, and MAX_PAGE_SIZE is 100 anyway.
  it('never raises the page size above the shared default', () => {
    const code = [CLIENT, QUERIES, LIST_PAGE, QUERIES_ROLES]
      .join('\n')
      .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
    expect(code).not.toMatch(/pageSize:\s*(?:[5-9]\d|\d{3,})/);
    expect(code).toContain('DEFAULT_PAGE_SIZE = 25');
  });
});

describe('the roles client calls endpoints the RBAC routers declare', () => {
  // Both routers live in one file, so the verb+path pairs are read once and asked about together.
  const rbacEndpoints = declared(RBAC_ROUTES);

  it('mounts the three routers the roles screens target', () => {
    for (const prefix of [
      "'/platform/roles'",
      "'/platform/role-assignments'",
      "'/platform/permissions'",
    ]) {
      expect(APP, `app.ts does not mount ${prefix}`).toContain(prefix);
    }
  });

  it.each([
    ['get', '/'],
    ['get', '/:id'],
    ['post', '/'],
    ['patch', '/:id'],
    ['delete', '/:id'],
  ])('serves %s %s on the roles and assignments routers', (verb, path) => {
    expect(rbacEndpoints).toContain(`${verb} ${path}`);
  });

  // The one endpoint this phase ADDS. Without it the validity-window dialog would 404 at runtime
  // only, and the screen would look complete.
  it('declares the assignment PATCH the window dialog calls, gated by role.assign', () => {
    const block = /router\.patch\(\s*'\/:id',[\s\S]{0,300}?updateAssignment/.exec(RBAC_ROUTES)?.[0];
    expect(block, 'no PATCH /:id reaching updateAssignment').toBeDefined();
    expect(block).toContain("authorize('role.assign')");
    expect(ROLE_CLIENT).toContain('/platform/role-assignments/${id}');
  });

  it('calls no roles path the routers do not declare', () => {
    const called = [...ROLE_CLIENT.matchAll(/`\/platform\/(roles|role-assignments)(\/[^`$]*)?/g)]
      .flatMap((m) => {
        const raw = m[2];
        if (raw === undefined || raw === '') return ['/'];
        return [raw.replace(/\/\$\{id\}/, '/:id')];
      })
      .map((path) => (path.startsWith('/$') ? '/:id' : path));
    expect(called.length, 'the scan itself must not match nothing').toBeGreaterThan(4);
    const unknown = called.filter(
      (path) => ![...rbacEndpoints].some((endpoint) => endpoint.endsWith(` ${path}`)),
    );
    expect(unknown, 'the roles client calls an endpoint the API does not declare').toEqual([]);
  });

  it('sorts the roles list only by fields the service declares sortable', () => {
    // `BaseRepository.list` silently falls back to `createdAt` for an undeclared sort field, so a
    // sortable column the API cannot sort by looks interactive and does nothing.
    const listRoles = /async listRoles\([\s\S]*?\n {2}}/.exec(RBAC_SERVICE)?.[0] ?? '';
    const declaredSorts = new Set(
      (/sortableFields: \[([^\]]+)\]/.exec(listRoles)?.[1] ?? '')
        .split(',')
        .map((s) => s.trim().replace(/'/g, '')),
    );
    expect(declaredSorts.size, 'the scan found no sortable fields').toBeGreaterThan(0);
    // The list is GROUPED by department rather than sorted by a clickable header, so it declares no
    // sortable columns at all — the check below therefore guards two things: any column that ever
    // comes back must be one the API can sort by, AND the sort the page actually sends must be.
    const sortableColumns = [
      ...ROLES_LIST_PAGE.matchAll(/key: '([a-zA-Z.]+)',\s*\n\s*header:[^\n]*\n\s*sortable: true/g),
    ].flatMap((m) => (m[1] === undefined ? [] : [m[1]]));
    for (const key of sortableColumns) {
      expect(declaredSorts, `${key} is not sortable on the API`).toContain(key);
    }
    const defaultSort = /sp\.get\('sort'\) \?\? '([a-zA-Z.]+):/.exec(ROLES_LIST_PAGE)?.[1];
    expect(defaultSort, 'the page must name the sort it sends').toBeDefined();
    expect(declaredSorts, `the default sort ${defaultSort ?? ''} is not sortable on the API`).toContain(
      defaultSort,
    );
  });

  // ADR-019 rule 5 again — the roles catalogue grows with every module and every administrator, so
  // a screen that asked for a bigger page to avoid paging is the pattern the ADR forbids. The
  // pickers ask for 8, which is a picker's page, not the list's.
  it('never raises the page size above the shared default', () => {
    const code = [ROLE_CLIENT, ROLES_LIST_PAGE, ROLE_DETAIL_PAGE, USER_ROLES_TAB]
      .join('\n')
      .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
    expect(code).not.toMatch(/pageSize:\s*(?:[5-9]\d|\d{3,})/);
  });

  // The whole point of decision R1: a bulk endpoint would have to re-implement the self-assignment
  // rule, the last-Super-Admin rule and the audit row, and would report one outcome for many
  // decisions. The client loops instead, and there is nothing on the server to call.
  it('has no bulk revoke endpoint to call', () => {
    for (const source of [ROLE_CLIENT, RBAC_ROUTES]) {
      expect(source).not.toMatch(/revoke-all|revokeAll\(|\/assignments['`]/);
    }
    // …and the screen that offers "revoke from everyone" drives the SINGLE revoke, in a loop.
    expect(ROLE_DETAIL_PAGE).toContain('revokeAllAssignments(');
    expect(ROLE_DETAIL_PAGE).toContain('revokeAssignment,');
    const loop = readFileSync(resolve(HERE, 'roles/lib/revoke-all.ts'), 'utf8');
    expect(loop).toContain('revokeOne(assignment.id)');
  });
});

describe('the assignment PATCH is version-checked at the contract boundary', () => {
  // The correction this phase turned on. Without `version` the endpoint is last-write-wins, and the
  // administrator whose change was overwritten is never told.
  it('requires a version in the update schema', () => {
    const schema = /export const UpdateRoleAssignmentSchema = z[\s\S]*?export type UpdateRoleAssignment/.exec(
      RBAC_CONTRACT,
    )?.[0];
    expect(schema, 'UpdateRoleAssignmentSchema not found').toBeDefined();
    expect(schema).toMatch(/version: zod3Number\(\)\.check\(integer\(\)\)\.min\(0\)/);
    expect(schema).toContain('.strict()');
    // Not `.optional()` anywhere near the version — that would reintroduce the fallback.
    expect(schema).not.toMatch(/version:[^\n]*optional/);
  });

  it('sends the version it read, on every window change', () => {
    const dialog = readFileSync(
      resolve(HERE, 'roles/components/AssignmentWindowDialog.tsx'),
      'utf8',
    );
    expect(dialog).toContain('version: assignment.version');
  });
});

describe('the module talks only to the surfaces it is allowed to', () => {
  // Two prefixes, and the second one is a decision rather than a convenience. Decision E1 puts the
  // employee ↔ login relationship in HR's hands, so System Administration ASKS HR to write it. Any
  // other `/hr` path appearing here would be this module reaching into someone else's business
  // logic, which is exactly what E1 exists to prevent.
  it('calls the platform, plus HR for the employee link and nothing else', () => {
    const prefixes = [...CLIENT.matchAll(/`(\/[a-z-]+)\//g)].flatMap((m) =>
      m[1] === undefined ? [] : [m[1]],
    );
    expect(new Set(prefixes)).toEqual(new Set(['/platform', '/hr']));
  });

  it('uses HR only for the employee register, and only its link sub-resource', () => {
    const hrResources = new Set(
      [...CLIENT.matchAll(/`\/hr\/([a-z-]+)/g)].flatMap((m) => (m[1] === undefined ? [] : [m[1]])),
    );
    expect(hrResources, 'the scan itself must not match nothing').not.toEqual(new Set());
    expect(hrResources).toEqual(new Set(['employees']));
    // The only sub-resource: nothing here touches hiring, contracts, leave or personnel actions.
    const subResources = new Set(
      [...CLIENT.matchAll(/`\/hr\/employees\/\$\{[a-zA-Z]+\}\/([a-z-]+)/g)].flatMap((m) =>
        m[1] === undefined ? [] : [m[1]],
      ),
    );
    expect(subResources).toEqual(new Set(['user-link']));
  });

  it('serves the HR link pair the client calls', () => {
    const hrEndpoints = declared(EMPLOYEE_ROUTES);
    expect(hrEndpoints).toContain('post /:id/user-link');
    expect(hrEndpoints).toContain('delete /:id/user-link');
  });

  // Roles, assignments and the permission registry ship now (SA-3/SA-4), but they belong to the
  // ROLES feature's client. One resource, one api/ file (ADR-013) — a second caller here would be a
  // second place to change when the endpoint moves. Settings remains a later phase outright.
  it('leaves the roles surface to the roles client, and later phases alone', () => {
    for (const path of [
      '/platform/roles',
      '/platform/role-assignments',
      '/platform/permissions',
      '/platform/settings',
      'effective-permissions',
    ]) {
      expect(CLIENT, `${path} does not belong in the users client`).not.toContain(path);
    }
  });
});

describe('SA-4 — the effective-permissions read', () => {
  // The path is a USERS sub-resource while the client lives beside the roles screens, so neither of
  // the two scans above covers it. This is the one that does.
  it('calls a path the users router actually declares', () => {
    expect(ROLE_CLIENT).toContain('/effective-permissions');
    expect(declared(USER_ROUTES)).toContain('get /:id/effective-permissions');
  });

  // The decision this endpoint turns on. `user.view` because the subject is an account, `role.view`
  // because the answer is made of roles — and NEITHER implies the other. `authorizeAny` would let
  // one of them through, which is the opposite of what is meant, so the chaining is pinned here.
  it('is gated by user.view AND role.view, chained', () => {
    const block =
      /router\.get\(\s*'\/:id\/effective-permissions',[\s\S]*?asyncHandler/.exec(USER_ROUTES)?.[0];
    expect(block, 'the route was not found').toBeDefined();
    expect(block).toContain('authenticate');
    expect(block).toContain("authorize('user.view')");
    expect(block).toContain("authorize('role.view')");
    expect(block, 'either-or is not the rule here').not.toContain('authorizeAny');
  });

  // A GET that wrote something would be a GET nobody expects to write.
  it('is read-only — no mutation and no bespoke audit action', () => {
    const controller = read('platform/users/user.controller.ts');
    const handler =
      /export const getUserEffectivePermissions[\s\S]*?\n};/.exec(controller)?.[0] ?? '';
    expect(handler, 'the handler was not found').not.toBe('');
    expect(handler).toContain("scopeSelector(ctx, 'user.view')");
    for (const forbidden of ['auditService', 'emit(', 'created(', 'noContent(']) {
      expect(handler, `${forbidden} has no place in a read`).not.toContain(forbidden);
    }
  });

  // SA-4 adds no cache. The projection is computed fresh precisely so there is no second thing to
  // invalidate, and a `staleTime` here would quietly reintroduce one in the browser instead.
  it('does not cache the projection in the client either', () => {
    const hook =
      /export const useEffectivePermissions[\s\S]*?\n {2}\}\);/.exec(QUERIES_ROLES)?.[0] ?? '';
    expect(hook, 'the hook was not found').not.toBe('');
    expect(hook).toContain('staleTime: 0');
  });
});

describe('the employee link is HR-owned and unwritable from here', () => {
  // The invariant decision E1 turns on. `user.employeeId` is the AUTHORITY for the link and carries
  // the unique index; if the update schema accepted it, System Administration would become a second
  // writer that knows about only one side of a two-sided fact.
  it('keeps employeeId out of the user update schema', () => {
    const schema = /export const UpdateUserSchema = z[\s\S]*?\.strict\(\)/.exec(USERS_CONTRACT)?.[0];
    expect(schema, 'UpdateUserSchema not found').toBeDefined();
    expect(schema).not.toContain('employeeId');
    // `.strict()` is what turns "not declared" into "rejected" rather than "ignored".
    expect(schema).toContain('.strict()');
  });

  it('never sends employeeId in a request body', () => {
    // Bodies are object literals. `employeeId` may appear as a parameter name and as a PATH segment
    // of the HR call — what it must never be is a key the client hands to an endpoint, because the
    // only writer of that field is HR's service.
    // The lookbehind excludes `${employeeId}` — a path interpolation, not an object key.
    const code = CLIENT.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
    expect(code).not.toMatch(/(?<!\$)\{\s*employeeId/);
  });

  // The two writers of `user.employeeId` are the creation path (HR provisioning passes it) and the
  // link pair. Both live in the users service, called by HR — never by a route.
  it('exposes no platform route that writes the link', () => {
    expect(USER_ROUTES).not.toContain('employee');
  });
});

describe('an account cannot be created without a way to sign in', () => {
  // The P1 review found this reachable: `CreateUserSchema` required neither identifier, so a record
  // that no `findByIdentifier` branch can ever match was creatable and looked entirely normal.
  it('requires an email or a username at the contract boundary', () => {
    const schema = /export const CreateUserSchema = z[\s\S]*?export type CreateUser/.exec(
      USERS_CONTRACT,
    )?.[0];
    expect(schema).toContain('username');
    expect(schema).toContain('.refine(hasLoginIdentifier');
  });

  it('states the same rule in the form before the round-trip', () => {
    expect(FORM).toContain('identifierRequired');
  });
});

// ── Approval chains (Gap 2) ──────────────────────────────────────────────────
//
// The same seam, for a screen whose whole output is a configuration nothing else validates at run
// time: a chain written against a path the API does not serve fails silently — the list comes back
// empty, which looks exactly like «no chain configured yet», which is a state the screen is
// supposed to show.

describe('the approval-chain screen calls the approvals router', () => {
  const APPROVAL_CLIENT = readFileSync(resolve(HERE, 'approvals/api/approval-api.ts'), 'utf8');
  const APPROVAL_PAGE = readFileSync(
    resolve(HERE, 'approvals/pages/ApprovalWorkflowsPage.tsx'),
    'utf8',
  );
  const APPROVAL_ROUTES = read('platform/approvals/approval.routes.ts');
  const APPROVALS_CONTRACT = readFileSync(
    resolve(HERE, '../../../../../packages/contracts/src/platform/approvals.ts'),
    'utf8',
  );

  it('is mounted where the client points', () => {
    expect(APP).toContain("api.use('/platform/approvals', buildApprovalsRouter())");
    expect(APPROVAL_CLIENT).toContain("get<ApprovalWorkflowDto[]>('/platform/approvals')");
    expect(APPROVAL_CLIENT).toContain("'/platform/approvals/request-types'");
  });

  it('uses the verbs the router declares', () => {
    // The save is a PUT to the collection, not a POST or a PATCH by id, because it writes «the
    // chain for THIS place», which may or may not already exist: the client names the row it
    // replaces in `basedOn`, or null where it saw none, and the server refuses any other basis as
    // stale (ADR-041 decision 9).
    expect(APPROVAL_ROUTES).toMatch(/router\.put\(\s*'\/'/);
    expect(APPROVAL_CLIENT).toContain("put<ApprovalWorkflowDto>('/platform/approvals', body)");
    expect(APPROVAL_ROUTES).toMatch(/router\.delete\(\s*'\/:id'/);
    expect(APPROVAL_CLIENT).toContain('del<void>(`/platform/approvals/${id}`)');
  });

  it('gates every route on the one key the screen is routed behind', () => {
    const gates = [...APPROVAL_ROUTES.matchAll(/authorize\('([^']+)'\)/g)].map((m) => m[1]);
    expect(gates.length).toBeGreaterThan(0);
    expect([...new Set(gates)]).toEqual(['approval.configure']);
  });

  it('sends the body the schema accepts, field for field', () => {
    const found = /export const SetApprovalWorkflowSchema = z[\s\S]*?\.strict\(\)/.exec(
      APPROVALS_CONTRACT,
    );
    const schema = found?.[0];
    expect(schema, 'SetApprovalWorkflowSchema not found').toBeDefined();
    // `basedOn` names the chain the save replaces, which the server refuses as stale unless it is
    // the place's row as it stands (ADR-041 decision 9); a screen that left it out would be refused
    // every save.
    for (const field of [
      'requestType',
      'departmentCatalogId',
      'branchId',
      'steps',
      'isActive',
      'basedOn',
    ]) {
      expect(schema).toContain(field);
      expect(APPROVAL_PAGE).toContain(`${field}:`);
    }
    // `.strict()` is what makes «the screen sends one extra key» a rejection rather than a silent
    // drop — and a silently dropped `branchId` writes the company default over an exception. The
    // match stops at the first `.strict()`, so it must be the schema's own, closing it, and not one
    // inside it: `basedOn`'s object is the named `ApprovalWorkflowBasisSchema`, declared above.
    expect(schema).toContain('.strict()');
    const rest = APPROVALS_CONTRACT.slice((found?.index ?? 0) + (schema?.length ?? 0));
    expect(rest).toMatch(/^;\s*export type SetApprovalWorkflow = /);
  });

  it('names the chain a draft replaces by one rule, however the draft reached its place', () => {
    // Add, Edit and the type and place selects all build the draft through `placed`, which names
    // the row the screen listed at its place when the draft opened, or null where it listed none
    // (`approvals/lib/chain-basis.ts`). A draft that named null over a listed chain would be
    // refused as stale at every save, which no refresh clears; one that read its basis from the
    // list as it refetches behind the dialog would name another administrator's newer save and
    // overwrite it.
    expect(APPROVAL_PAGE).toMatch(/const emptyDraft = [^=]*=>\s*placed\(/);
    expect(APPROVAL_PAGE).toContain('setDraft(emptyDraft(firstType, workflows.data ?? []))');
    expect(APPROVAL_PAGE.match(/setDraft\(\s*placed\(/g)).toHaveLength(4);
    expect(APPROVAL_PAGE).not.toMatch(/basedOn: (null|basis)/);
    expect(APPROVAL_PAGE).not.toContain('basisAt(');
  });

  it('offers only the levels the engine can resolve', () => {
    // A free-text level would typecheck as a string and resolve to «nobody holds this»: nobody
    // decides its rung as their own, so it is passed when a staffed rung above it is decided, and
    // with no staffed rung above it a request that reaches it waits `unstaffed` until an override
    // within reach decides it — a chain that looks configured and does not run as written.
    expect(APPROVAL_PAGE).toContain('APPROVAL_LEVELS.map');
    expect(APPROVALS_CONTRACT).toContain(
      "export const APPROVAL_LEVELS = ['unit', 'department', 'branch', 'organization'] as const",
    );
  });

  it('offers only the permission keys the request type declares', () => {
    // Same failure, one axis over: a key the request type does not offer is nobody's on its rung,
    // whether no module declares it or another type's module does, so its rung is passed or waits
    // as above. The server refuses it too, by the type's own keys; the screen simply never offers
    // it.
    expect(APPROVAL_PAGE).toContain('keysFor(draft.requestType).map');
    expect(read('platform/approvals/approval.service.ts')).toContain(
      "throw new BusinessRuleError('approvals.unknownPermissionKey')",
    );
  });
});

// «البرمجيات والإصدارات» (/system/stack) — the one page here with a backend of its own
// (`platform/software-stack`). One read and one action, each on its own key: the read is the page,
// the action is «فحص الآن». The router is read inside each test, so a missing file fails these
// tests by name rather than the whole suite.
describe('the software page calls the software-stack router', () => {
  const STACK_CLIENT = readFileSync(resolve(HERE, 'stack/api/stack-api.ts'), 'utf8');
  const STACK_ROUTES = (): string => read('platform/software-stack/software-stack.routes.ts');

  it('is mounted where the client points', () => {
    expect(APP).toContain("api.use('/platform/software-stack', buildSoftwareStackRouter())");
    expect(STACK_CLIENT).toContain("get<SoftwareStackDto>('/platform/software-stack', options)");
    expect(STACK_CLIENT).toContain("post<SoftwareStackDto>('/platform/software-stack/checks', {})");
  });

  it('uses the verbs and paths the router declares', () => {
    const endpoints = declared(STACK_ROUTES());
    expect(endpoints).toContain('get /');
    expect(endpoints).toContain('post /checks');
  });

  it('gates the read on the page’s key and the check on its own', () => {
    const routes = STACK_ROUTES();
    expect(routes).toMatch(/router\.get\(\s*'\/',[^)]*authorize\('softwareStack\.view'\)/);
    expect(routes).toMatch(/router\.post\(\s*'\/checks',[^)]*authorize\('softwareStack\.check'\)/);
  });

  it('sends the empty body the strict schema accepts', () => {
    const contract = readFileSync(
      resolve(HERE, '../../../../../packages/contracts/src/platform/software-stack.ts'),
      'utf8',
    );
    expect(contract).toContain(
      'export const RequestSoftwareStackCheckSchema = z.object({}).strict();',
    );
  });
});
