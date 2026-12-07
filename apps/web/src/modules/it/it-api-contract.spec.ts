// The UI→API seam, checked against the API itself.
//
// This suite exists because of the one class of bug the sandbox cannot catch any other way. The
// integration tests prove the backend works; the component tests prove the screens render. What
// neither proves is that the screens call the endpoints the backend actually serves — a typo in a
// path, a wrong verb, or a sort field the API rejects all typecheck, lint and render perfectly,
// and fail only when a real user clicks the button.
//
// So this reads the IT route files from `apps/api` and the IT api/ surface from here, and asserts
// they agree. It is a source-level check on purpose: it needs no database, no server and no
// network, so it runs everywhere including CI's fastest job.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const API_SRC = resolve(HERE, '../../../../api/src/modules/it');

const read = (path: string): string => readFileSync(resolve(API_SRC, path), 'utf8');
const CLIENT = readFileSync(resolve(HERE, 'api/it-api.ts'), 'utf8');

const ASSET_ROUTES = read('assets/asset.routes.ts');
const CATALOG_ROUTES = read('catalog-items/catalog-item.routes.ts');
const VENDOR_ROUTES = read('vendors/vendor.routes.ts');
const TICKET_ROUTES = read('tickets/ticket.routes.ts');
const PRIORITY_ROUTES = read('tickets/priority.routes.ts');
const ORDER_ROUTES = read('maintenance/order.routes.ts');
const PLAN_ROUTES = read('maintenance/plan.routes.ts');
const PART_ROUTES = read('spare-parts/part.routes.ts');
const PRODUCT_ROUTES = read('software/product.routes.ts');
const INSTALLATION_ROUTES = read('software/installation.routes.ts');
const LICENSE_ROUTES = read('licenses/license.routes.ts');
const PEOPLE_ROUTES = read('people/people.routes.ts');
const ASSET_SERVICE = read('assets/asset.service.ts');
const CATALOG_SERVICE = read('catalog-items/catalog-item.service.ts');
const VENDOR_SERVICE = read('vendors/vendor.service.ts');
const TICKET_REPOSITORY = read('tickets/ticket.repository.ts');
const PRIORITY_REPOSITORY = read('tickets/priority.repository.ts');
const ORDER_REPOSITORY = read('maintenance/order.repository.ts');
const PLAN_REPOSITORY = read('maintenance/plan.repository.ts');
const PART_REPOSITORY = read('spare-parts/part.repository.ts');
const PRODUCT_REPOSITORY = read('software/product.repository.ts');
const INSTALLATION_REPOSITORY = read('software/installation.repository.ts');
const LICENSE_REPOSITORY = read('licenses/license.repository.ts');
const MANIFEST = read('it.module.ts');

/** The verb+path pairs a router declares, e.g. `get /by-code/:code`. */
const declared = (routes: string): Set<string> => {
  const found = new Set<string>();
  for (const match of routes.matchAll(/router\.(get|post|patch|delete)\(\s*'([^']+)'/g)) {
    found.add(`${match[1]} ${match[2]}`);
  }
  return found;
};

describe('every endpoint the IT client calls exists on the API', () => {
  it('mounts the three routers the client targets', () => {
    for (const prefix of ['/it/assets', '/it/catalog-items', '/it/vendors']) {
      expect(MANIFEST, `manifest does not mount ${prefix}`).toContain(`prefix: '${prefix}'`);
    }
  });

  it('assets: the IT-1 registry plus IT-2 custody', () => {
    const routes = declared(ASSET_ROUTES);
    expect(routes).toEqual(
      new Set([
        // IT-1 — the registry
        'get /',
        // The name filter's options — «Drop Down مع قابليه للكتابة».
        'get /names',
        'get /by-code/:code',
        'post /labels',
        'get /:id',
        'post /',
        'patch /:id',
        'delete /:id',
        // IT-2 — custody: four NAMED actions, never a generic PATCH (design §4.3)
        'post /:id/assign',
        'post /:id/return',
        'post /:id/transfer',
        'post /:id/dispose',
        'get /:id/history',
        'get /:id/assignments',
        // «نقل إلى فرع» (2026-11-11): several assets to ONE branch, all or none — a held one with
        // its custody. A literal path, never under '/:id'.
        'post /move-branch',
        // …and where it (and «تحويل إلى فرع») may go: the branches the custody grant reaches, as
        // only the server can judge them.
        'get /move-targets',
        // «رفع جماعي» (2026-11-16): one multipart endpoint, previewed then applied — a literal path,
        // never under '/:id'.
        'post /import',
        // …and the branches it may register in: the ones the create grant reaches, as only the
        // server can judge them.
        'get /import/branches',
        // «عداد الطابعة» (2026-11-19): the printer's counter readings — a fact of the printer, on
        // this router (no consumables route authorizes on `itAsset`).
        'get /:id/counter-readings',
      ]),
    );
    expect(CLIENT).toContain('get<ItPrinterCounterDto>(`/it/assets/${assetId}/counter-readings`)');
    expect(
      /router\.get\(\s*'\/:id\/counter-readings',\s*authenticate,\s*authorize\('itAsset\.view'\)/u.test(
        ASSET_ROUTES,
      ),
    ).toBe(true);
    // …and the client calls exactly those.
    expect(CLIENT).toContain('`/it/assets${buildQuery(params)}`');
    // Narrowed by the categories chosen — «والبيانات اللى فى فلتر الفئات هي نفسها تتفلتر بناء على
    // الفئات» — as the `categoryId` list the names query declares.
    expect(CLIENT).toContain(
      'get<ItAssetNamesDto>(`/it/assets/names${buildQuery({ categoryId: [...categoryIds] })}`)',
    );
    // A literal segment registered after '/:id' would be swallowed by the id matcher — and 400.
    const registered = (path: string): number =>
      ASSET_ROUTES.search(new RegExp(`router\\.get\\(\\s*'${path}'`));
    expect(registered('/names')).toBeGreaterThan(-1);
    expect(registered('/names')).toBeLessThan(registered('/:id'));
    expect(registered('/move-targets')).toBeGreaterThan(-1);
    expect(registered('/move-targets')).toBeLessThan(registered('/:id'));
    expect(CLIENT).toContain('`/it/assets/${id}`');
    expect(CLIENT).toContain('`/it/assets/by-code/${encodeURIComponent(code)}`');
    expect(CLIENT).toContain("post<ItAssetDto>('/it/assets'");
    expect(CLIENT).toContain("postBinary('/it/assets/labels'");
    // …and the client calls each custody action at the path the API serves it on.
    for (const action of ['assign', 'return', 'transfer', 'dispose']) {
      expect(CLIENT).toContain(`/it/assets/\${id}/${action}`);
    }
    expect(CLIENT).toContain('`/it/assets/${id}/history');
    expect(CLIENT).toContain('`/it/assets/${id}/assignments');
    expect(CLIENT).toContain("post<ItAssetsBranchMoveResultDto>('/it/assets/move-branch'");
    expect(CLIENT).toContain("get<ItMoveTargetsDto>('/it/assets/move-targets')");
  });

  // «رفع جماعي»: the preview and the apply are the SAME multipart post — the file in `file`, the
  // fields beside it — registered before every '/:id' route, on the grant «تسجيل أصل» rides.
  it('assets: the bulk upload — one multipart post, before the id matcher, on the create grant', () => {
    const route = /router\.post\(\s*'\/import'[\s\S]*?\);/.exec(ASSET_ROUTES)?.[0] ?? '';
    expect(route, 'post /import is not declared').not.toBe('');
    expect(route).toContain("authorize('itAsset.create')");
    const firstIdRoute = ASSET_ROUTES.search(/router\.(?:get|post|patch|delete)\(\s*'\/:id/);
    expect(ASSET_ROUTES.search(/router\.post\(\s*'\/import'/)).toBeLessThan(firstIdRoute);
    expect(CLIENT).toContain("upload<ItAssetImportPreviewDto>('/it/assets/import'");
    expect(CLIENT).toContain("upload<ItAssetImportResultDto>('/it/assets/import'");
    expect(CLIENT).toContain("form.append('file', file)");
    // The branch select's list: the move dialogs' shape, judged on the create grant, and a
    // literal segment ahead of the id matcher like every other.
    const branches =
      /router\.get\(\s*'\/import\/branches'[\s\S]*?\);/.exec(ASSET_ROUTES)?.[0] ?? '';
    expect(branches, 'get /import/branches is not declared').not.toBe('');
    expect(branches).toContain("authorize('itAsset.create')");
    expect(ASSET_ROUTES.search(/router\.get\(\s*'\/import\/branches'/)).toBeLessThan(firstIdRoute);
    expect(CLIENT).toContain("get<ItMoveTargetsDto>('/it/assets/import/branches')");
  });

  it('mounts the cross-asset custody register', () => {
    expect(MANIFEST).toContain("prefix: '/it/assignments'");
    expect(CLIENT).toContain('getPage<ItAssetAssignmentDto>(`/it/assignments');
  });

  it('catalog items: list, create, update — and no delete, because rows archive (FR-11)', () => {
    const routes = declared(CATALOG_ROUTES);
    expect(routes).toEqual(new Set(['get /', 'post /', 'patch /:id']));
    expect([...routes].some((r) => r.startsWith('delete'))).toBe(false);
    expect(CLIENT).not.toContain("del<void>('/it/catalog-items");
  });

  it('vendors: list, get, create, update — archive, never delete (FR-11)', () => {
    const routes = declared(VENDOR_ROUTES);
    expect(routes).toEqual(new Set(['get /', 'get /:id', 'post /', 'patch /:id']));
    expect(CLIENT).not.toContain("del<void>('/it/vendors");
  });

  it('exposes resolve-by-id, the half of ADR-019 rule 5 a picker cannot fake', () => {
    expect(declared(VENDOR_ROUTES)).toContain('get /:id');
    expect(CLIENT).toContain('`/it/vendors/${id}`');
  });

  it('tickets: the read pair, the edit, and one endpoint per NAMED transition (§4.4)', () => {
    const routes = declared(TICKET_ROUTES);
    expect(routes).toEqual(
      new Set([
        'get /',
        'post /',
        'get /:id',
        'patch /:id',
        // Each transition carries a different required fact, so each has its own endpoint — and
        // none of them is a generic PATCH of `status`, which would let a client invent a move.
        'post /:id/assign',
        'post /:id/status',
        'post /:id/resolve',
        'post /:id/close',
        'post /:id/reopen',
        'post /:id/cancel',
        // The stream: history AND conversation, one collection, one route pair.
        'get /:id/comments',
        'post /:id/comments',
      ]),
    );
    expect(MANIFEST).toContain("prefix: '/it/tickets'");
    expect(CLIENT).toContain('getPage<ItTicketDto>(`/it/tickets${buildQuery(params)}`)');
    expect(CLIENT).toContain('`/it/tickets/${id}`');
    for (const action of ['assign', 'status', 'resolve', 'close', 'reopen', 'cancel', 'comments']) {
      expect(CLIENT, `client never calls /${action}`).toContain(`/it/tickets/\${id}/${action}`);
    }
  });

  // Design §2's files row is explicit: "additive attachments · NO NEW UPLOAD PATH". IT must not
  // mint an upload endpoint of its own — a ticket attachment is an ordinary platform file carrying
  // the owning `entityRef`. Pinned in both directions, because the tempting shortcut (an
  // `/it/tickets/:id/attachments` proxy, as HR applicants have) is exactly what the design forbids
  // here, and it would also mint a second permission surface over the same bytes.
  it('attachments ride platform/files additively — IT declares no upload path of its own', () => {
    const routes = declared(TICKET_ROUTES);
    for (const route of routes) {
      expect(route, 'IT must not serve its own attachment endpoint').not.toContain('attachment');
    }
    expect(CLIENT).toContain("upload<FileDto>('/platform/files'");
    // …and it names the owning entity, which is what makes the file findable from the ticket.
    expect(CLIENT).toContain("form.append('moduleId', 'it')");
    expect(CLIENT).toContain("form.append('entityType', 'ticket')");
  });

  it('maintenance orders: the read pair, the edit, and one endpoint per NAMED transition (§4.7)', () => {
    const routes = declared(ORDER_ROUTES);
    expect(routes).toEqual(
      new Set([
        'get /',
        'post /',
        'get /:id',
        'patch /:id',
        // The consumed parts are a SEPARATE read, because they live in the ledger and not on the
        // order (ADR-024). An embedded list would be a second copy to drift.
        'get /:id/parts',
        'post /:id/start',
        'post /:id/complete',
        'post /:id/cancel',
      ]),
    );
    // No delete: an order is a business record. It ends by completing or by cancelling.
    expect([...routes].some((r) => r.startsWith('delete'))).toBe(false);
    expect(MANIFEST).toContain("prefix: '/it/maintenance-orders'");
    expect(CLIENT).toContain('getPage<ItMaintenanceOrderDto>(`/it/maintenance-orders');
    for (const action of ['start', 'complete', 'cancel', 'parts']) {
      expect(CLIENT, `client never calls /${action}`).toContain(
        `/it/maintenance-orders/\${id}/${action}`,
      );
    }
  });

  it('maintenance plans: CRUD plus the two named state actions — never a delete (FR-11)', () => {
    const routes = declared(PLAN_ROUTES);
    expect(routes).toEqual(
      new Set([
        'get /',
        'post /',
        'get /:id',
        'patch /:id',
        'post /:id/activate',
        'post /:id/deactivate',
      ]),
    );
    expect([...routes].some((r) => r.startsWith('delete'))).toBe(false);
    expect(MANIFEST).toContain("prefix: '/it/maintenance-plans'");
    expect(CLIENT).toContain('getPage<ItMaintenancePlanDto>(`/it/maintenance-plans');
    expect(CLIENT).toContain("active ? 'activate' : 'deactivate'");
  });

  // FR-9, pinned as an ABSENCE. Stock leaves the store only through an order's completion, so a
  // consumption endpoint must not exist — not on the store's router, and not in the client. This
  // is the single most tempting thing for a later change to add, and adding it would break the one
  // question the ledger exists to answer: which repair used the part.
  it('spare parts: receipts and movements — and NO consumption endpoint anywhere (FR-9)', () => {
    const routes = declared(PART_ROUTES);
    expect(routes).toEqual(
      new Set([
        'get /',
        'post /',
        'get /:id',
        'patch /:id',
        'post /:id/receipts',
        'get /:id/movements',
      ]),
    );
    expect([...routes].some((r) => r.startsWith('delete'))).toBe(false);
    for (const route of routes) {
      expect(route, 'stock must never leave the store outside an order').not.toMatch(
        /consume|issue|withdraw/i,
      );
    }
    expect(CLIENT).not.toMatch(/consumeSparePart|issueSparePart/);
    expect(MANIFEST).toContain("prefix: '/it/spare-parts'");
    expect(CLIENT).toContain('`/it/spare-parts/${id}/receipts`');
    expect(CLIENT).toContain('`/it/spare-parts/${id}/movements');
  });

  it('software products: CRUD, archived never deleted (FR-11)', () => {
    const routes = declared(PRODUCT_ROUTES);
    expect(routes).toEqual(new Set(['get /', 'post /', 'get /:id', 'patch /:id']));
    expect([...routes].some((r) => r.startsWith('delete'))).toBe(false);
    expect(MANIFEST).toContain("prefix: '/it/software-products'");
    expect(CLIENT).toContain('getPage<ItSoftwareProductDto>(`/it/software-products');
    expect(CLIENT).toContain('`/it/software-products/${id}`');
  });

  it('installations: CRUD plus the named remove — and no delete', () => {
    const routes = declared(INSTALLATION_ROUTES);
    expect(routes).toEqual(
      new Set(['get /', 'post /', 'get /:id', 'patch /:id', 'post /:id/remove']),
    );
    expect([...routes].some((r) => r.startsWith('delete'))).toBe(false);
    expect(MANIFEST).toContain("prefix: '/it/software-installations'");
    expect(CLIENT).toContain('`/it/software-installations/${id}/remove`');
  });

  it('licences: CRUD plus the seats panel — and NO reveal endpoint (§13-Q5)', () => {
    const routes = declared(LICENSE_ROUTES);
    expect(routes).toEqual(
      new Set(['get /', 'post /', 'get /:id', 'patch /:id', 'get /:id/installations']),
    );
    expect([...routes].some((r) => r.startsWith('delete'))).toBe(false);
    // §13-Q5 adopted plain text under the permission. A reveal route would imply a protection the
    // design deliberately did not buy, and would need its own gate nobody specified.
    for (const route of routes) {
      expect(route, 'no reveal endpoint').not.toMatch(/reveal|key|secret/i);
    }
    expect(CLIENT).not.toMatch(/revealLicense|revealKey/);
    expect(MANIFEST).toContain("prefix: '/it/licenses'");
    expect(CLIENT).toContain('`/it/licenses/${id}/installations');
  });

  it('priorities: list, create, update — archived, never deleted, because tickets point at them', () => {
    const routes = declared(PRIORITY_ROUTES);
    expect(routes).toEqual(new Set(['get /', 'post /', 'patch /:id']));
    expect([...routes].some((r) => r.startsWith('delete'))).toBe(false);
    expect(MANIFEST).toContain("prefix: '/it/ticket-priorities'");
    expect(CLIENT).toContain('/it/ticket-priorities');
  });
});

// The people IT names — HR's facts read through IT's OWN routes, so no IT screen needs HR's
// `employee.view`: «يظهرله اسم الموظف من الاتش ار كل المواظفين سواء اللى مشى او اللى موجود».
describe('the people and technicians the IT client reads exist on the API', () => {
  it('mounts both read-only routers', () => {
    expect(MANIFEST).toContain("prefix: '/it/people'");
    expect(MANIFEST).toContain("prefix: '/it/technicians'");
    // Read-only by construction: IT writes nothing about a person. `/recipients` (2026-11-18) is a
    // hand-over's box, in every branch.
    expect(declared(PEOPLE_ROUTES)).toEqual(
      new Set(['get /', 'get /recipients', 'get /:employeeId']),
    );
    // Declared before `/:employeeId`, or Express reads «recipients» as an id and answers 404.
    const at = (path: string): number =>
      PEOPLE_ROUTES.search(new RegExp(`router\\.get\\(\\s*'${path}'`, 'u'));
    expect(at('/recipients')).toBeGreaterThan(-1);
    expect(at('/recipients')).toBeLessThan(at('/:employeeId'));
  });

  it('the client calls them — and never HR’s employee endpoint', () => {
    expect(CLIENT).toContain('getPage<ItPersonDto>(`/it/people${buildQuery(params)}`)');
    expect(CLIENT).toContain('`/it/people/${employeeId}`');
    // The answer is the list itself — `ok(res, items)`, no paging — so `get`, not `getPage`.
    expect(CLIENT).toContain(
      'get<ItRecipientDto[]>(`/it/people/recipients${buildQuery({ search, pageSize })}`)',
    );
    expect(CLIENT).toContain('`/it/technicians${buildQuery(');
    expect(CLIENT).not.toContain('/hr/employees');
  });
});

// FR-19 — the mobile lines: the register, its custody intervals, and the line acknowledgments.
// The three routers are found by the function each exports, not by a file name, and each is read
// on its own — `declared()` over a whole file would mix two routers kept in one.
describe('the mobile lines the IT client calls exist on the API, on the lines’ own grants', () => {
  const DIR = resolve(API_SRC, 'mobile-lines');
  const router = (name: string): string => {
    const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.routes.ts')) : [];
    for (const file of files) {
      const text = readFileSync(resolve(DIR, file), 'utf8');
      const body = new RegExp(`export const ${name} = [\\s\\S]*?\\n};`).exec(text)?.[0];
      if (body !== undefined) return body;
    }
    return '';
  };
  const LINES = router('buildItMobileLinesRouter');
  const INTERVALS = router('buildItMobileLineAssignmentsRouter');
  const RECEIPTS = router('buildItMobileLineReceiptsRouter');

  /** The grants one route rides — `authorize('x')` and every key of `authorizeAny('x', 'y')`. */
  const gates = (routes: string, verb: string, path: string): string[] => {
    const route =
      new RegExp(`router\\.${verb}\\(\\s*'${path}'[\\s\\S]*?\\);`).exec(routes)?.[0] ?? '';
    return [...route.matchAll(/authorize(?:Any)?\(([^)]*)\)/g)].flatMap((m) =>
      [...(m[1] ?? '').matchAll(/'([^']+)'/g)].flatMap((k) => (k[1] ? [k[1]] : [])),
    );
  };

  it('mounts the three routers', () => {
    for (const prefix of [
      '/it/mobile-lines',
      '/it/mobile-line-assignments',
      '/it/mobile-line-receipts',
    ]) {
      expect(MANIFEST, `manifest does not mount ${prefix}`).toContain(`prefix: '${prefix}'`);
    }
  });

  it('the register: list, figures, read, register, edit, history — and four NAMED actions', () => {
    expect(declared(LINES)).toEqual(
      new Set([
        'get /',
        'get /summary',
        'post /',
        'get /:id',
        'patch /:id',
        'get /:id/history',
        // Custody and the network's stop are actions, never a PATCH of `status`.
        'post /:id/assign',
        'post /:id/return',
        'post /:id/suspend',
        'post /:id/reactivate',
      ]),
    );
    // The literal segment before the id matcher, or `summary` would be read as an id.
    expect(LINES.indexOf("'/summary'")).toBeLessThan(LINES.indexOf("'/:id'"));
    expect(CLIENT).toContain('getPage<ItMobileLineDto>(`/it/mobile-lines${buildQuery(params)}`)');
    expect(CLIENT).toContain('`/it/mobile-lines/summary${buildQuery(params)}`');
    expect(CLIENT).toContain("post<ItMobileLineDto>('/it/mobile-lines'");
    expect(CLIENT).toContain('`/it/mobile-lines/${id}`');
    expect(CLIENT).toContain('`/it/mobile-lines/${id}/history');
    for (const action of ['assign', 'return', 'suspend', 'reactivate']) {
      expect(CLIENT, `client never calls /${action}`).toContain(
        `/it/mobile-lines/\${id}/${action}`,
      );
    }
  });

  it('the intervals: one read-only list — an employee’s lines, a line’s chain', () => {
    expect(declared(INTERVALS)).toEqual(new Set(['get /']));
    expect(CLIENT).toContain('`/it/mobile-line-assignments${buildQuery(params)}`');
  });

  it('the acknowledgments: the device receipt’s preview, read, reprint and signed copy', () => {
    expect(declared(RECEIPTS)).toEqual(
      new Set([
        'post /preview',
        'get /:id',
        'post /:id/print',
        'get /:id/signed-copy',
        'post /:id/signed-copy',
        'delete /:id/signed-copy',
      ]),
    );
    expect(RECEIPTS.indexOf("'/preview'")).toBeLessThan(RECEIPTS.indexOf("'/:id'"));
    expect(CLIENT).toContain("'/it/mobile-line-receipts/preview'");
    expect(CLIENT).toContain('`/it/mobile-line-receipts/${id}`');
    expect(CLIENT).toContain('`/it/mobile-line-receipts/${id}/print`');
    expect(CLIENT).toContain('`/it/mobile-line-receipts/${id}/signed-copy`');
  });

  // «فى الـ IT ظبط صلاحيات الشاشات عشان أقدر أتحكم فيها» (2026-11-17): the lines' own keys, each
  // action exactly what the same route rode under the asset key before — reads on view, the
  // hand-over and return on the ONE custody grant, suspend and reactivate on edit, and the paper's
  // writes on the custody grant like a device's.
  it('every route rides the lines’ own gate, the action the asset key gave it before', () => {
    const expected: [string, string, string, string][] = [
      [LINES, 'get', '/', 'itMobileLine.view'],
      [LINES, 'get', '/summary', 'itMobileLine.view'],
      [LINES, 'post', '/', 'itMobileLine.create'],
      [LINES, 'get', '/:id', 'itMobileLine.view'],
      [LINES, 'patch', '/:id', 'itMobileLine.edit'],
      [LINES, 'get', '/:id/history', 'itMobileLine.view'],
      [LINES, 'post', '/:id/assign', 'itMobileLine.assign'],
      [LINES, 'post', '/:id/return', 'itMobileLine.assign'],
      [LINES, 'post', '/:id/suspend', 'itMobileLine.edit'],
      [LINES, 'post', '/:id/reactivate', 'itMobileLine.edit'],
      [INTERVALS, 'get', '/', 'itMobileLine.view'],
      [RECEIPTS, 'post', '/preview', 'itMobileLine.assign'],
      [RECEIPTS, 'get', '/:id', 'itMobileLine.view'],
      [RECEIPTS, 'post', '/:id/print', 'itMobileLine.view'],
      [RECEIPTS, 'get', '/:id/signed-copy', 'itMobileLine.view'],
      [RECEIPTS, 'post', '/:id/signed-copy', 'itMobileLine.assign'],
      [RECEIPTS, 'delete', '/:id/signed-copy', 'itMobileLine.assign'],
    ];
    for (const [routes, verb, path, permission] of expected) {
      expect(gates(routes, verb, path), `${verb} ${path}`).toEqual([permission]);
    }
  });

  // No «either key» fallback: an asset key that still opened a line route would make the roles
  // screen's row for the lines mean nothing. Every route each router declares, read one by one.
  it('no route rides an asset key — only the lines’ own, all declared in the manifest', () => {
    for (const routes of [LINES, INTERVALS, RECEIPTS]) {
      for (const route of declared(routes)) {
        const [verb = '', path = ''] = route.split(' ');
        const keys = gates(routes, verb, path);
        expect(keys.length, route).toBeGreaterThan(0);
        for (const key of keys) expect(key, route).toMatch(/^itMobileLine\./u);
      }
    }
    expect(MANIFEST).toContain("'itMobileLine'");
  });

  it('declares no filter the contract does not', () => {
    const CONTRACTS = readFileSync(
      resolve(HERE, '../../../../../packages/contracts/src/modules/it.ts'),
      'utf8',
    );
    const schema =
      /ListItMobileLinesQuerySchema = PaginationQuerySchema\.extend\(\{([\s\S]*?)\}\)/.exec(
        CONTRACTS,
      )?.[1] ?? '';
    for (const field of [
      'search',
      'networks',
      'status',
      'branchId',
      'holderEmployeeId',
      'holderKind',
    ]) {
      expect(schema, `${field} is not a declared line filter`).toContain(`${field}:`);
    }
  });
});

// FR-20 — the consumables: the store's items and their NAMED movements, the ledger across items,
// and the memo an issue writes. Each router is found through the manifest — the builder a prefix
// mounts, then that builder's own body in whichever routes file declares it — so this reads the
// API's wiring rather than a file name it guessed, and `declared()` never mixes two routers.
describe('the consumables the IT client calls exist on the API, on the store’s own grants', () => {
  const routeFiles = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = resolve(dir, entry.name);
      if (entry.isDirectory()) return routeFiles(full);
      return entry.name.endsWith('.routes.ts') ? [full] : [];
    });
  const ROUTE_FILES = routeFiles(API_SRC).map((file) => readFileSync(file, 'utf8'));
  /** The body of the router the manifest mounts at `prefix`, or '' when nothing is mounted. */
  const router = (prefix: string): string => {
    const builder = new RegExp(`prefix: '${prefix}', router: (\\w+)\\(\\)`).exec(MANIFEST)?.[1];
    if (builder === undefined) return '';
    for (const text of ROUTE_FILES) {
      const body = new RegExp(`export const ${builder} = [\\s\\S]*?\\n};`).exec(text)?.[0];
      if (body !== undefined) return body;
    }
    return '';
  };
  const ITEMS = router('/it/consumables');
  const LEDGER = router('/it/consumable-movements');
  const MEMOS = router('/it/consumable-memos');

  /** The grants one route rides — `authorize('x')` and every key of `authorizeAny('x', 'y')`. */
  const gates = (routes: string, verb: string, path: string): string[] => {
    const route =
      new RegExp(`router\\.${verb}\\(\\s*'${path}'[\\s\\S]*?\\);`).exec(routes)?.[0] ?? '';
    return [...route.matchAll(/authorize(?:Any)?\(([^)]*)\)/g)].flatMap((m) =>
      [...(m[1] ?? '').matchAll(/'([^']+)'/g)].flatMap((k) => (k[1] ? [k[1]] : [])),
    );
  };

  it('mounts the three routers', () => {
    for (const prefix of ['/it/consumables', '/it/consumable-movements', '/it/consumable-memos']) {
      expect(MANIFEST, `manifest does not mount ${prefix}`).toContain(`prefix: '${prefix}'`);
    }
  });

  it('the store: list, read, add, edit, one item’s movements — and four NAMED movements', () => {
    expect(declared(ITEMS)).toEqual(
      new Set([
        'get /',
        'post /',
        'get /:id',
        'patch /:id',
        'get /:id/movements',
        // «عداد الطابعة» (2026-11-19): a toner's cartridges and the pages each printed.
        'get /:id/cartridges',
        // Stock moves only by a named movement, never by a PATCH of a quantity (ADR-024) — and
        // the issue is ONE action for one memo, however many items it carries.
        'post /issue',
        // «تحويل إلى فرع»: one store's items, each with how many, to another branch's store — ONE
        // action for the whole transfer, as the issue is for its memo.
        'post /transfer',
        // …and where it may go: the branches the store's custody grant reaches, as only the server
        // can judge them (2026-11-17 — the assets' `move-targets` judges the assets' grant).
        'get /transfer-targets',
        'post /:id/receive',
        'post /:id/scrap',
        'post /:id/return',
      ]),
    );
    // A literal segment registered after '/:id' would be read as an item id — and 400.
    expect(ITEMS.indexOf("'/transfer-targets'")).toBeGreaterThan(-1);
    expect(ITEMS.indexOf("'/transfer-targets'")).toBeLessThan(ITEMS.indexOf("'/:id'"));
    expect(CLIENT).toContain('getPage<ItConsumableDto>(`/it/consumables${buildQuery(params)}`)');
    expect(CLIENT).toContain("post<ItConsumableDto>('/it/consumables'");
    expect(CLIENT).toContain("post<ItConsumableIssueResultDto>('/it/consumables/issue'");
    expect(CLIENT).toContain("post<ItConsumableTransferResultDto>('/it/consumables/transfer'");
    expect(CLIENT).toContain("get<ItMoveTargetsDto>('/it/consumables/transfer-targets')");
    expect(CLIENT).toContain('`/it/consumables/${id}`');
    for (const action of ['receive', 'scrap', 'return']) {
      expect(CLIENT, `client never calls /${action}`).toContain(`/it/consumables/\${id}/${action}`);
    }
    expect(CLIENT).toContain('get<ItConsumableCartridgesDto>(`/it/consumables/${id}/cartridges`)');
  });

  // Append-only for QUANTITIES: one list, and one correction — «تعديل الجهاز» (2026-11-17), the
  // device an issued unit sits in, which moves no counter. No general PATCH of a row, no delete.
  it('the ledger: one list — the screen, an item, an asset, a person — and «تعديل الجهاز»', () => {
    expect(declared(LEDGER)).toEqual(new Set(['get /', 'patch /:id/installed-on']));
    expect(CLIENT).toContain('`/it/consumable-movements${buildQuery(params)}`');
    expect(CLIENT).toContain(
      'patch<ItConsumableMovementDto>(`/it/consumable-movements/${id}/installed-on`, body)',
    );
    // The body is the contract's own strict schema — validated by the route, typed by the client.
    expect(LEDGER).toMatch(/validate\(\{[^}]*body: SetItConsumableInstalledOnSchema/u);
    expect(CLIENT).toMatch(
      /body: SetItConsumableInstalledOn,\s*\): Promise<ItConsumableMovementDto>/u,
    );
    // …and a change moves the ledger's own subtree: every place a row is read (the screen, an
    // item's movements, both assets' cards, a person's card) and the memo whose line it rewrote.
    const queries = readFileSync(resolve(HERE, 'api/it-queries.ts'), 'utf8');
    const hook =
      /export const useSetItConsumableInstalledOn = [\s\S]*?\n\};/.exec(queries)?.[0] ?? '';
    expect(hook).toContain('api.setConsumableInstalledOn(id, body)');
    expect(hook).toContain('queryKey: itKeys.consumables');
  });

  it('the memo: read, print again with the same number, and the signed copy', () => {
    expect(declared(MEMOS)).toEqual(
      new Set([
        'get /:id',
        'post /:id/print',
        'get /:id/signed-copy',
        'post /:id/signed-copy',
        'delete /:id/signed-copy',
      ]),
    );
    expect(CLIENT).toContain('`/it/consumable-memos/${id}`');
    expect(CLIENT).toContain('`/it/consumable-memos/${id}/print`');
    expect(CLIENT).toContain('`/it/consumable-memos/${id}/signed-copy`');
  });

  // The store's own keys since 2026-11-17 («فى الـ IT ظبط صلاحيات الشاشات عشان أقدر أتحكم فيها»),
  // each action exactly what the same route rode under the asset key before: reads (and the memo's
  // reprint) on view, adding an item on create, editing it, receiving and scrapping on edit, and
  // the custody surface — the issue, the return, the memo's signed copy, the transfer and where it
  // may go — on the ONE custody grant.
  it('every route rides the store’s own gate, the action the asset key gave it before', () => {
    const expected: [string, string, string, string][] = [
      [ITEMS, 'get', '/', 'itConsumable.view'],
      [ITEMS, 'post', '/', 'itConsumable.create'],
      [ITEMS, 'get', '/:id', 'itConsumable.view'],
      [ITEMS, 'patch', '/:id', 'itConsumable.edit'],
      [ITEMS, 'get', '/:id/movements', 'itConsumable.view'],
      [ITEMS, 'get', '/:id/cartridges', 'itConsumable.view'],
      [ITEMS, 'post', '/issue', 'itConsumable.assign'],
      // A transfer rides the custody grant the issue and the return ride — and so does the list
      // of where it may go, judged by that very grant.
      [ITEMS, 'post', '/transfer', 'itConsumable.assign'],
      [ITEMS, 'get', '/transfer-targets', 'itConsumable.assign'],
      [ITEMS, 'post', '/:id/receive', 'itConsumable.edit'],
      [ITEMS, 'post', '/:id/scrap', 'itConsumable.edit'],
      [ITEMS, 'post', '/:id/return', 'itConsumable.assign'],
      [LEDGER, 'get', '/', 'itConsumable.view'],
      // «تعديل الجهاز» rides the issue's own grant — the device is the issue's own field.
      [LEDGER, 'patch', '/:id/installed-on', 'itConsumable.assign'],
      [MEMOS, 'get', '/:id', 'itConsumable.view'],
      [MEMOS, 'post', '/:id/print', 'itConsumable.view'],
      [MEMOS, 'get', '/:id/signed-copy', 'itConsumable.view'],
      [MEMOS, 'post', '/:id/signed-copy', 'itConsumable.assign'],
      [MEMOS, 'delete', '/:id/signed-copy', 'itConsumable.assign'],
    ];
    for (const [routes, verb, path, permission] of expected) {
      expect(gates(routes, verb, path), `${verb} ${path}`).toEqual([permission]);
    }
  });

  // No «either key» fallback: an asset key that still opened a store route would make the roles
  // screen's row for the consumables mean nothing. Every route each router declares, one by one.
  it('no route rides an asset key — only the store’s own, all declared in the manifest', () => {
    for (const routes of [ITEMS, LEDGER, MEMOS]) {
      for (const route of declared(routes)) {
        const [verb = '', path = ''] = route.split(' ');
        const keys = gates(routes, verb, path);
        expect(keys.length, route).toBeGreaterThan(0);
        for (const key of keys) expect(key, route).toMatch(/^itConsumable\./u);
      }
    }
    expect(MANIFEST).toContain("'itConsumable'");
  });

  // The transfer dialog asks the store's own list — never the assets' `move-targets`, which
  // answers for `itAsset.assign` and would offer a store keeper the reach of a grant they may not
  // hold (or 403 them outright).
  it('the transfer dialog asks where the STORE’s grant reaches, under its own query key', () => {
    const queries = readFileSync(resolve(HERE, 'api/it-queries.ts'), 'utf8');
    const hook =
      /export const useItConsumableTransferTargets = [\s\S]*?\n {2}\}\);/.exec(queries)?.[0] ?? '';
    expect(hook).toContain('queryFn: api.consumableTransferTargets');
    expect(hook).toContain("listKey(MODULE, 'consumableTransferTargets')");
    const dialogs = readFileSync(resolve(HERE, 'components/ConsumableDialogs.tsx'), 'utf8');
    const transfer =
      /export const TransferConsumablesDialog = [\s\S]*?\n};/.exec(dialogs)?.[0] ?? '';
    expect(transfer).toContain('useItConsumableTransferTargets(open)');
    expect(transfer).not.toContain('useItMoveTargets');
  });

  // The client's params are an open record and the schemas are strict, so a filter name only one
  // side knows typechecks on both and answers 400. Read from each screen's own request.
  it('sends only filters the contract declares — the store’s and the ledger’s', () => {
    const CONTRACTS = readFileSync(
      resolve(HERE, '../../../../../packages/contracts/src/modules/it.ts'),
      'utf8',
    );
    const schema = (name: string): string =>
      new RegExp(`${name} = PaginationQuerySchema\\.extend\\(\\{([\\s\\S]*?)\\}\\)`).exec(
        CONTRACTS,
      )?.[1] ?? '';
    // The memo's keys may carry a line of comment and more than the URL (the ledger's grant).
    const request =
      /const params = useMemo\(\s*\(\) => \(\{([\s\S]*?)\}\),\s*(?:\/\/[^\n]*\n\s*)*\[paramsKey[^\]]*\]/;
    const sent = (page: string): string[] => {
      const body = request.exec(readFileSync(resolve(HERE, page), 'utf8'))?.[1] ?? '';
      // Paging and the sort travel on the shared pagination schema.
      return [...body.matchAll(/(\w+):/g)]
        .map((match) => match[1] as string)
        .filter((key) => !['page', 'pageSize', 'sortBy', 'sortDir'].includes(key));
    };
    const store = sent('pages/ConsumablesPage.tsx');
    expect(store).toEqual(
      expect.arrayContaining(['search', 'typeId', 'branchId', 'belowMin', 'active']),
    );
    for (const field of store) {
      expect(schema('ListItConsumablesQuerySchema'), `${field} is not a store filter`).toContain(
        `${field}:`,
      );
    }
    // The ledger's screen, and the three narrowed reads: one item's dialog, an asset's card and a
    // person's card.
    // A person's «عهد إدارات وقّع عليها» card (2026-11-19) reads the ledger by `responsibleEmployeeId`.
    const ledger = [
      ...sent('pages/ConsumableMovementsPage.tsx'),
      'consumableId',
      'responsibleEmployeeId',
    ];
    expect(ledger).toEqual(
      expect.arrayContaining([
        'kind',
        'typeId',
        'branchId',
        'employeeId',
        'departmentId',
        'locationId',
        'assetId',
        'from',
        'to',
        'search',
      ]),
    );
    for (const field of ledger) {
      expect(
        schema('ListItConsumableMovementsQuerySchema'),
        `${field} is not a ledger filter`,
      ).toContain(`${field}:`);
    }
  });

  // An undeclared `sortBy` does not error — the repository falls back to its own order — so a
  // header the API does not sort by would look like it worked and sorted by something else.
  it('offers only sort headers the store’s register sorts by', () => {
    const dir = resolve(API_SRC, 'consumables');
    const sortable = new Set(
      (existsSync(dir) ? readdirSync(dir) : [])
        .filter((file) => file.endsWith('.ts') && !file.includes('.spec.'))
        .flatMap((file) =>
          [
            ...readFileSync(resolve(dir, file), 'utf8').matchAll(
              /(?:sortableFields:\s*|SORTABLE\w*\s*=\s*)\[([^\]]*)\]/g,
            ),
          ].flatMap((m) => [...(m[1] ?? '').matchAll(/'([^']+)'/g)].map((k) => k[1] as string)),
        ),
    );
    for (const field of [
      'code',
      'name',
      'typeName',
      'unit',
      'onHandQty',
      'issuedQty',
      'scrappedQty',
      'minQty',
    ]) {
      expect(sortable, `${field} is not a sortable store column`).toContain(field);
    }
  });
});

// The `/it` dashboard (design §11) — «عايزك تعمل فى الـ /it الرئيسية.. Dashboard». Two reads, both on
// the asset register's view grant and both validated against the dashboard's own query schema, so
// the page's `categoryId` list and `branchId` are what the API reads. The router is found through
// the manifest, as the consumables' are: the builder a prefix mounts, then its body.
describe('the dashboard the IT home calls exists on the API, on the asset view grant', () => {
  const routeFiles = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = resolve(dir, entry.name);
      if (entry.isDirectory()) return routeFiles(full);
      return entry.name.endsWith('.routes.ts') ? [full] : [];
    });
  const builder = /prefix: '\/it\/dashboard', router: (\w+)\(\)/.exec(MANIFEST)?.[1];
  const DASHBOARD =
    builder === undefined
      ? ''
      : (routeFiles(API_SRC)
          .map((file) => readFileSync(file, 'utf8'))
          .map((text) => new RegExp(`export const ${builder} = [\\s\\S]*?\\n};`).exec(text)?.[0])
          .find((body) => body !== undefined) ?? '');
  const route = (path: string): string =>
    new RegExp(`router\\.get\\(\\s*'${path}'[\\s\\S]*?\\);`).exec(DASHBOARD)?.[0] ?? '';

  it('mounts the dashboard router', () => {
    expect(MANIFEST, 'manifest does not mount /it/dashboard').toContain("prefix: '/it/dashboard'");
    expect(DASHBOARD, 'the dashboard router was not found').not.toBe('');
  });

  it('serves the two reads the page calls — and nothing it writes', () => {
    expect(declared(DASHBOARD)).toEqual(new Set(['get /assets', 'get /activity']));
    expect(CLIENT).toContain(
      'get<ItDashboardAssetsDto>(`/it/dashboard/assets${buildQuery(params)}`)',
    );
    expect(CLIENT).toContain(
      'get<ItDashboardActivityDto>(`/it/dashboard/activity${buildQuery(params)}`)',
    );
  });

  it('gates both on itAsset.view and validates both against the dashboard’s query', () => {
    for (const path of ['/assets', '/activity']) {
      expect(route(path), path).toContain("authorize('itAsset.view')");
      expect(route(path), path).toContain('ItDashboardQuerySchema');
    }
  });
});

// FR-21 — «فحص أجهزة السيارة» (docs/12-planning/it-vehicle-checks-design.md §6.1): the phone form's
// three calls — the car list, filing a report, one photo onto it — every one on the form's one
// grant, so a reporter needs no Fleet or asset grant. The dashboard («تمام نفذا الـ Dashboard بتاعت
// الفحص», 2026-11-10) reads them back on `itVehicleCheck.view` — the figures, the list, one report
// and its photos' bytes — and deletes a wrong one on `itVehicleCheck.delete`; the reporter, who
// holds only `create`, reads none of it.
describe('vehicle checks: the form’s and the dashboard’s calls exist on the API, each on its grant', () => {
  const FILE = resolve(API_SRC, 'vehicle-checks/vehicle-check.routes.ts');
  const ROUTES = existsSync(FILE) ? readFileSync(FILE, 'utf8') : '';
  const route = (verb: string, path: string): string =>
    new RegExp(`router\\.${verb}\\(\\s*'${path.replace(/[/:]/g, '\\$&')}'[\\s\\S]*?\\);`).exec(
      ROUTES,
    )?.[0] ?? '';
  /** The grants one route rides — `authorize('x')` and every key of `authorizeAny('x', 'y')`. */
  const gates = (verb: string, path: string): string[] =>
    [...route(verb, path).matchAll(/authorize(?:Any)?\(([^)]*)\)/g)].flatMap((m) =>
      [...(m[1] ?? '').matchAll(/'([^']+)'/g)].flatMap((k) => (k[1] ? [k[1]] : [])),
    );

  it('mounts the router the client targets', () => {
    expect(ROUTES, 'vehicle-checks/vehicle-check.routes.ts was not found').not.toBe('');
    expect(MANIFEST).toContain(
      "prefix: '/it/vehicle-checks', router: buildItVehicleChecksRouter()",
    );
    expect(ROUTES).toContain('export const buildItVehicleChecksRouter');
  });

  it('serves the form’s three calls and the dashboard’s five — and nothing else', () => {
    expect(declared(ROUTES)).toEqual(
      new Set([
        'get /vehicles',
        'post /',
        'post /:id/photos',
        'get /dashboard',
        'get /',
        'get /:id',
        'get /:id/photos/:fileId',
        'delete /:id',
      ]),
    );
    // The car list, every page of it (ADR-037), at the path the API serves it on.
    expect(CLIENT).toContain(
      'getPage<ItVehicleOptionDto>(`/it/vehicle-checks/vehicles${buildQuery({ page, pageSize })}`)',
    );
    expect(CLIENT).toContain('fetchWholeCatalog(');
    expect(CLIENT).toContain("post<ItVehicleCheckDto>('/it/vehicle-checks', body)");
    expect(CLIENT).toContain('upload<ItVehicleCheckDto>(`/it/vehicle-checks/${id}/photos`, form)');
  });

  it('gates all three on itVehicleCheck.create, and on nothing else', () => {
    for (const [verb, path] of [
      ['get', '/vehicles'],
      ['post', '/'],
      ['post', '/:id/photos'],
    ] as const) {
      expect(gates(verb, path), `${verb} ${path}`).toEqual(['itVehicleCheck.create']);
    }
    expect(MANIFEST, 'the grant is declared').toContain("'itVehicleCheck'");
  });

  it('declares the literal paths before the id matcher, so neither is read as a report id', () => {
    // Where the router DECLARES a path — not where a comment names it.
    const at = (path: string): number =>
      ROUTES.search(
        new RegExp(`router\\.(?:get|post|patch|delete)\\(\\s*'${path.replace(/[/:]/g, '\\$&')}'`),
      );
    for (const literal of ['/vehicles', '/dashboard']) {
      expect(at(literal), literal).toBeGreaterThan(-1);
      expect(at(literal), literal).toBeLessThan(at('/:id'));
    }
  });

  it('the dashboard’s client calls are the paths the API serves', () => {
    expect(CLIENT).toContain(
      'get<ItVehicleCheckDashboardDto>(`/it/vehicle-checks/dashboard${buildQuery(params)}`)',
    );
    expect(CLIENT).toContain(
      'getPage<ItVehicleCheckDto>(`/it/vehicle-checks${buildQuery(params)}`)',
    );
    expect(CLIENT).toContain('get<ItVehicleCheckDto>(`/it/vehicle-checks/${id}`)');
    // The photo's bytes through the token: an <img src> would send none.
    expect(CLIENT).toContain('fetchBlob(`/it/vehicle-checks/${id}/photos/${fileId}`)');
    expect(CLIENT).toContain('del<void>(`/it/vehicle-checks/${id}`)');
  });

  it('gates every read on itVehicleCheck.view, and the delete on itVehicleCheck.delete', () => {
    for (const [verb, path] of [
      ['get', '/dashboard'],
      ['get', '/'],
      ['get', '/:id'],
      ['get', '/:id/photos/:fileId'],
    ] as const) {
      expect(gates(verb, path), `${verb} ${path}`).toEqual(['itVehicleCheck.view']);
    }
    expect(gates('delete', '/:id')).toEqual(['itVehicleCheck.delete']);
  });

  it('validates what the dashboard sends against the contract', () => {
    expect(route('get', '/dashboard')).toContain('ItVehicleCheckDashboardQuerySchema');
    expect(route('get', '/')).toContain('ListItVehicleChecksQuerySchema');
    expect(route('get', '/:id/photos/:fileId')).toContain('ItVehicleCheckPhotoParamSchema');
    expect(route('get', '/:id')).toMatch(/IdParamSchema/);
    expect(route('delete', '/:id')).toMatch(/IdParamSchema/);
  });

  it('validates what the client sends against the contract', () => {
    expect(route('get', '/vehicles')).toContain('PaginationQuerySchema');
    expect(route('post', '/')).toContain('CreateItVehicleCheckSchema');
    const photos = route('post', '/:id/photos');
    expect(photos).toContain('ItVehicleCheckIdParamSchema');
    expect(photos).toContain('ItVehicleCheckPhotoFieldsSchema');
    // The multipart parts the intake reads: the file, and its `clientPhotoId` beside it.
    expect(photos).toContain('signedCopyUpload()');
    expect(CLIENT).toContain("form.append('clientPhotoId', photo.clientPhotoId)");
    expect(CLIENT).toContain("form.append('file', photo.file, photo.fileName)");
  });
});

describe('the permissions the API enforces are the ones the UI gates on', () => {
  // Matches both `authorize('x')` and every key inside `authorizeAny('x', 'y')`.
  const enforced = (routes: string): Set<string> =>
    new Set(
      [...routes.matchAll(/authorize(?:Any)?\(([^)]*)\)/g)].flatMap((m) =>
        [...(m[1] ?? '').matchAll(/'([^']+)'/g)].flatMap((k) => (k[1] ? [k[1]] : [])),
      ),
    );

  it('assets', () => {
    expect(enforced(ASSET_ROUTES)).toEqual(
      new Set([
        'itAsset.view',
        'itAsset.create',
        'itAsset.edit',
        'itAsset.delete',
        'itAsset.assign',
        'itAsset.dispose',
      ]),
    );
  });

  // Design §7: ONE custody grant for assign + return + transfer — they are a single operational
  // surface — and disposal keeps its own, because writing an asset off is a different, terminal
  // decision. Pinned because collapsing them later would silently widen who can write assets off.
  it('custody: assign/return/transfer share a grant; dispose has its own', () => {
    for (const action of ['assign', 'return', 'transfer']) {
      const route =
        new RegExp(`router\\.post\\(\\s*'/:id/${action}'[\\s\\S]*?\\);`).exec(ASSET_ROUTES)?.[0] ??
        '';
      expect(route, `${action} must ride itAsset.assign`).toContain("authorize('itAsset.assign')");
    }
    // «نقل إلى فرع» moves a held asset's custody with it: the same grant, no key of its own.
    const move = /router\.post\(\s*'\/move-branch'[\s\S]*?\);/.exec(ASSET_ROUTES)?.[0] ?? '';
    expect(move, 'move-branch must ride itAsset.assign').toContain("authorize('itAsset.assign')");
    // Where a move may go is judged by that same grant — the very test the move applies.
    const targets = /router\.get\(\s*'\/move-targets'[\s\S]*?\);/.exec(ASSET_ROUTES)?.[0] ?? '';
    expect(targets, 'move-targets must ride itAsset.assign').toContain(
      "authorize('itAsset.assign')",
    );
    const dispose = /router\.post\(\s*'\/:id\/dispose'[\s\S]*?\);/.exec(ASSET_ROUTES)?.[0] ?? '';
    expect(dispose).toContain("authorize('itAsset.dispose')");
  });

  it('custody READS ride itAsset.view — history shows nothing the asset does not', () => {
    for (const path of ['history', 'assignments']) {
      const route =
        new RegExp(`router\\.get\\(\\s*'/:id/${path}'[\\s\\S]*?\\);`).exec(ASSET_ROUTES)?.[0] ?? '';
      expect(route).toContain("authorize('itAsset.view')");
    }
  });

  it('label printing rides itAsset.view — a label shows nothing view cannot (§4.2)', () => {
    const labels = /router\.post\(\s*'\/labels'[\s\S]*?\);/.exec(ASSET_ROUTES)?.[0] ?? '';
    expect(labels).toContain("authorize('itAsset.view')");
  });

  // Catalogs split their gates, and the split is load-bearing in BOTH directions. Reading serves
  // three callers: the asset form's category dropdown (`itAsset.view`), the consumables screens'
  // type list (`itConsumable.view`, the store's own read grant since 2026-11-17) and the catalogs
  // screen itself (`itCatalog.manage`, design §7) — gating the read on the first alone locked the
  // catalog administrator out of the very list they manage, and would leave a store keeper without
  // the assets a type filter that 403s. Writing stays `itCatalog.manage`. Pinned here so a later
  // tightening fails this test instead of silently emptying every dropdown in the module, or
  // re-breaking the admin.
  it('catalogs: read takes ANY of the three grants, writes need itCatalog.manage', () => {
    const list = /router\.get\(\s*'\/'[\s\S]*?\);/.exec(CATALOG_ROUTES)?.[0] ?? '';
    expect(list).toContain("authorizeAny('itAsset.view', 'itConsumable.view', 'itCatalog.manage')");
    for (const verb of ['post', 'patch']) {
      const write = new RegExp(`router\\.${verb}\\([\\s\\S]*?\\);`).exec(CATALOG_ROUTES)?.[0] ?? '';
      expect(write).toContain("authorize('itCatalog.manage')");
    }
  });

  it('vendors', () => {
    expect(enforced(VENDOR_ROUTES)).toEqual(new Set(['itVendor.view', 'itVendor.manage']));
    // Resolve-by-id takes the SAME gate as the list — it returns one row of what the list already
    // returns, so it must not become a quieter way in.
    const byId = /router\.get\(\s*'\/:id'[\s\S]*?\);/.exec(VENDOR_ROUTES)?.[0] ?? '';
    expect(byId).toContain("authorize('itVendor.view')");
  });

  // §7's help-desk split, pinned in both directions. `view/create/edit` is the ordinary trio;
  // `assign` and `close` are SEPARATE because deciding who does the work — and deciding a ticket
  // is finished — are different authorities from doing the work.
  it('tickets: five gates, and each transition rides the one the design gives it', () => {
    expect(enforced(TICKET_ROUTES)).toEqual(
      new Set([
        'itTicket.view',
        'itTicket.create',
        'itTicket.edit',
        'itTicket.assign',
        'itTicket.close',
      ]),
    );
    const route = (verb: string, path: string): string =>
      new RegExp(`router\\.${verb}\\(\\s*'${path.replace(/[/:]/g, '\\$&')}'[\\s\\S]*?\\);`).exec(
        TICKET_ROUTES,
      )?.[0] ?? '';
    expect(route('post', '/:id/assign')).toContain("authorize('itTicket.assign')");
    for (const path of ['/:id/status', '/:id/resolve']) {
      expect(route('post', path), `${path} must ride itTicket.edit`).toContain(
        "authorize('itTicket.edit')",
      );
    }
    for (const path of ['/:id/close', '/:id/reopen']) {
      expect(route('post', path), `${path} must ride itTicket.close`).toContain(
        "authorize('itTicket.close')",
      );
    }
  });

  // FR-14, and it is the one rule a reviewer would most likely "fix" by mistake. Cancelling your
  // OWN open ticket and commenting on your OWN ticket are not privileges, so neither route mints a
  // work grant — both ride `itTicket.view` and the ownership check lives in the service, where the
  // ticket is actually in hand. Pinned so tightening either gate fails here rather than silently
  // taking a requester's own ticket away from them.
  it('the requester’s own cancel and own comment ride view, never a work grant (FR-14)', () => {
    const cancel = /router\.post\(\s*'\/:id\/cancel'[\s\S]*?\);/.exec(TICKET_ROUTES)?.[0] ?? '';
    expect(cancel).toContain("authorize('itTicket.view')");
    expect(cancel).not.toContain('itTicket.close');
    const comment = /router\.post\(\s*'\/:id\/comments'[\s\S]*?\);/.exec(TICKET_ROUTES)?.[0] ?? '';
    expect(comment).toContain("authorize('itTicket.view')");
    expect(comment).not.toContain('itTicket.edit');
  });

  // Same shape, same reason, as the catalog read gate: the ticket form's priority dropdown must
  // populate for anyone who can open a ticket, while the settings screen is the admin's.
  it('priorities: read takes EITHER grant, writes need itSlaPolicy.manage', () => {
    const list = /router\.get\(\s*'\/'[\s\S]*?\);/.exec(PRIORITY_ROUTES)?.[0] ?? '';
    expect(list).toContain("authorizeAny('itTicket.view', 'itSlaPolicy.manage')");
    for (const verb of ['post', 'patch']) {
      const write =
        new RegExp(`router\\.${verb}\\([\\s\\S]*?\\);`).exec(PRIORITY_ROUTES)?.[0] ?? '';
      expect(write).toContain("authorize('itSlaPolicy.manage')");
    }
  });

  // §7's maintenance split. `edit` covers the planning fields AND starting the work; `complete`
  // covers BOTH ways an order ends. Pinned because collapsing `complete` into `edit` would let
  // anyone who can schedule a repair also consume stock, which is the whole point of the split.
  it('maintenance orders: four gates, each transition on the one the design gives it', () => {
    expect(enforced(ORDER_ROUTES)).toEqual(
      new Set([
        'itMaintenance.view',
        'itMaintenance.create',
        'itMaintenance.edit',
        'itMaintenance.complete',
      ]),
    );
    const route = (verb: string, path: string): string =>
      new RegExp(`router\\.${verb}\\(\\s*'${path.replace(/[/:]/g, '\\$&')}'[\\s\\S]*?\\);`).exec(
        ORDER_ROUTES,
      )?.[0] ?? '';
    expect(route('post', '/:id/start')).toContain("authorize('itMaintenance.edit')");
    for (const path of ['/:id/complete', '/:id/cancel']) {
      expect(route('post', path), `${path} must ride itMaintenance.complete`).toContain(
        "authorize('itMaintenance.complete')",
      );
    }
    expect(route('get', '/:id/parts')).toContain("authorize('itMaintenance.view')");
  });

  // A plan GENERATES work orders, so editing one changes what the module does on its own — the
  // `itSlaPolicy.manage` argument, applied to the other clock in this module. Reading rides the
  // ordinary maintenance view, because a schedule nobody can see is a schedule nobody can plan by.
  it('maintenance plans: read on itMaintenance.view, writes on itMaintenancePlan.manage', () => {
    expect(enforced(PLAN_ROUTES)).toEqual(
      new Set(['itMaintenance.view', 'itMaintenancePlan.manage']),
    );
    for (const path of ['/', '/:id']) {
      const read =
        new RegExp(`router\\.get\\(\\s*'${path.replace(/[/:]/g, '\\$&')}'[\\s\\S]*?\\);`).exec(
          PLAN_ROUTES,
        )?.[0] ?? '';
      expect(read).toContain("authorize('itMaintenance.view')");
    }
    for (const path of ['/:id/activate', '/:id/deactivate']) {
      const action =
        new RegExp(`router\\.post\\(\\s*'${path.replace(/[/:]/g, '\\$&')}'[\\s\\S]*?\\);`).exec(
          PLAN_ROUTES,
        )?.[0] ?? '';
      expect(action).toContain("authorize('itMaintenancePlan.manage')");
    }
  });

  // §7: the store grant covers the catalogue AND receipts. It must NOT reach a maintenance order,
  // which is the only path stock leaves by — so the storekeeper cannot issue their own parts.
  it('spare parts: two gates, and neither one is a maintenance grant', () => {
    expect(enforced(PART_ROUTES)).toEqual(new Set(['itSparePart.view', 'itSparePart.manage']));
    const receipt = /router\.post\(\s*'\/:id\/receipts'[\s\S]*?\);/.exec(PART_ROUTES)?.[0] ?? '';
    expect(receipt).toContain("authorize('itSparePart.manage')");
    const movements = /router\.get\(\s*'\/:id\/movements'[\s\S]*?\);/.exec(PART_ROUTES)?.[0] ?? '';
    expect(movements).toContain("authorize('itSparePart.view')");
  });

  // §7 gives products and installations ONE grant. Pinned in both directions: splitting it would
  // add a permission the design does not have, and widening it to the licence surface would let a
  // software administrator edit purchase records.
  it('software: one grant for products and installations, and it does not reach licences', () => {
    expect(enforced(INSTALLATION_ROUTES)).toEqual(
      new Set(['itSoftware.view', 'itSoftware.manage']),
    );
    // The product READ takes either grant, so a licence form's product field populates — and the
    // employee tasks' assign key (FR-23), so a manager names a task's program without a software
    // grant.
    const productList = /router\.get\(\s*'\/'[\s\S]*?\);/.exec(PRODUCT_ROUTES)?.[0] ?? '';
    expect(productList).toContain(
      "authorizeAny('itSoftware.view', 'itLicense.view', 'itEmployeeTask.assign')",
    );
    for (const verb of ['post', 'patch']) {
      const write = new RegExp(`router\\.${verb}\\([\\s\\S]*?\\);`).exec(PRODUCT_ROUTES)?.[0] ?? '';
      expect(write).toContain("authorize('itSoftware.manage')");
    }
  });

  it('licences: their own two gates, and the seats panel rides the SOFTWARE view', () => {
    expect(enforced(LICENSE_ROUTES)).toEqual(
      new Set(['itLicense.view', 'itLicense.manage', 'itSoftware.view']),
    );
    // The rows are installations, so a licence viewer who cannot see installations gets the count
    // and not the names.
    const seats =
      /router\.get\(\s*'\/:id\/installations'[\s\S]*?\);/.exec(LICENSE_ROUTES)?.[0] ?? '';
    expect(seats).toContain("authorize('itSoftware.view')");
  });

  it('declares every gate the manifest knows about, and no invented one', () => {
    const used = new Set([
      ...enforced(ASSET_ROUTES),
      ...enforced(CATALOG_ROUTES),
      ...enforced(VENDOR_ROUTES),
      ...enforced(TICKET_ROUTES),
      ...enforced(PRIORITY_ROUTES),
      ...enforced(ORDER_ROUTES),
      ...enforced(PLAN_ROUTES),
      ...enforced(PART_ROUTES),
      ...enforced(PRODUCT_ROUTES),
      ...enforced(INSTALLATION_ROUTES),
      ...enforced(LICENSE_ROUTES),
    ]);
    for (const permission of used) {
      const [resource, action] = permission.split('.');
      expect(MANIFEST, `${permission} is not declared`).toContain(`'${resource}'`);
      expect(action).toBeDefined();
    }
  });
});

describe('the sort fields the tables offer are the ones the API accepts', () => {
  const sortable = (service: string): string[] => {
    const raw = /sortableFields:\s*\[([^\]]*)\]/.exec(service)?.[1] ?? '';
    return [...raw.matchAll(/'([^']+)'/g)].flatMap((m) => (m[1] ? [m[1]] : []));
  };

  // A `sortBy` the API does not declare does NOT error — `BaseRepository.list` falls back to
  // `createdAt` — so an undeclared sort header is worse than a broken one: it looks like it
  // worked and sorted by something else. These are the sortable columns the IT screens offer.
  it('assets list', () => {
    const allowed = sortable(ASSET_SERVICE);
    for (const field of ['assetCode', 'name', 'status']) expect(allowed).toContain(field);
  });

  it('catalogs list', () => {
    expect(sortable(CATALOG_SERVICE)).toContain('sortOrder');
  });

  it('vendors list', () => {
    expect(sortable(VENDOR_SERVICE)).toContain('name');
  });

  // The ticket queue's sortable headers, and the settings table's. Both were trimmed to exactly
  // what the repositories allow — `title` and the two SLA targets are deliberately NOT sortable
  // headers, because the API would silently sort by `createdAt` instead.
  it('tickets queue', () => {
    const allowed = sortable(TICKET_REPOSITORY);
    for (const field of ['createdAt', 'ticketCode', 'status', 'sla.resolutionDueAt']) {
      expect(allowed).toContain(field);
    }
    expect(allowed).not.toContain('title');
  });

  // The IT-4 tables. Same trap, same guard: `summary` and `kind` are deliberately NOT sortable
  // headers on the maintenance board, because the API would silently sort by `createdAt` instead.
  it('maintenance board', () => {
    const allowed = sortable(ORDER_REPOSITORY);
    for (const field of ['createdAt', 'orderCode', 'status', 'scheduledFor']) {
      expect(allowed).toContain(field);
    }
    expect(allowed).not.toContain('summary');
  });

  it('maintenance plans table', () => {
    const allowed = sortable(PLAN_REPOSITORY);
    for (const field of ['nextDueAt', 'name']) expect(allowed).toContain(field);
    expect(allowed).not.toContain('lastCompletedAt');
  });

  it('spare parts table', () => {
    const allowed = sortable(PART_REPOSITORY);
    for (const field of ['partCode', 'name', 'onHandQty']) expect(allowed).toContain(field);
  });

  it('software and licence tables', () => {
    expect(sortable(PRODUCT_REPOSITORY)).toContain('name');
    expect(sortable(INSTALLATION_REPOSITORY)).toContain('installedAt');
    const licences = sortable(LICENSE_REPOSITORY);
    expect(licences).toContain('expiresAt');
    // `seatsUsed` and `state` are DERIVED, so they cannot be sort keys — an undeclared `sortBy`
    // silently falls back to `createdAt`, which would look like it worked.
    expect(licences).not.toContain('seatsUsed');
    expect(licences).not.toContain('state');
  });

  it('priorities table', () => {
    const allowed = sortable(PRIORITY_REPOSITORY);
    expect(allowed).toContain('rank');
    expect(allowed).not.toContain('responseMinutes');
  });
});

describe('the client sends only filters the API declares', () => {
  const CONTRACTS = readFileSync(
    resolve(HERE, '../../../../../packages/contracts/src/modules/it.ts'),
    'utf8',
  );
  const filters = (schemaName: string): string => {
    const found = new RegExp(
      `${schemaName} = PaginationQuerySchema.extend\\(\\{([\\s\\S]*?)\\}\\)`,
    ).exec(CONTRACTS)?.[1];
    expect(found, `${schemaName} not found`).toBeDefined();
    return found ?? '';
  };

  it('assets: search, categoryId, status, branchId, name', () => {
    const schema = filters('ListItAssetsQuerySchema');
    for (const field of ['search', 'categoryId', 'status', 'branchId', 'name']) {
      expect(schema, `${field} is not a declared asset filter`).toContain(`${field}:`);
    }
  });

  // «وعايز الأتنين دول يبقوا Multiselect» — both lists. The names travel as ONE escaped name list,
  // which is what the schema reads: an array would be joined with plain commas by `buildQuery` and
  // cut a name holding a comma in two.
  it('the category and name lists: the names query takes the categories, names go escaped', () => {
    const names = /ListItAssetNamesQuerySchema = z\s*\.object\(\{([\s\S]*?)\}\)/.exec(CONTRACTS);
    expect(names?.[1] ?? '').toContain('categoryId: listQuery(objectId())');
    expect(filters('ListItAssetsQuerySchema')).toContain('name: nameListQuery()');
    expect(filters('ListItAssignmentsQuerySchema')).toContain('assetName: nameListQuery()');
    for (const page of ['pages/AssetsListPage.tsx', 'pages/CustodyPage.tsx']) {
      const src = readFileSync(resolve(HERE, page), 'utf8');
      expect(src, page).toContain('categoryId: categoryQuery(categoryIds)');
    }
    expect(readFileSync(resolve(HERE, 'pages/AssetsListPage.tsx'), 'utf8')).toContain(
      'name: namesQuery(names)',
    );
    expect(readFileSync(resolve(HERE, 'pages/CustodyPage.tsx'), 'utf8')).toContain(
      'assetName: namesQuery(assetNames)',
    );
  });

  // «زود الفلتر بتاع الجدول ببيانات الجدول» — a filter for each of the custody register's columns.
  // The client's params are an open record and the schema is strict, so a name only one side
  // knows typechecks on both and answers 400: the register would not load at all. Read from the
  // screen's own request, so a rename on either side fails here.
  it('custody register: a filter for each column, and none the API does not declare', () => {
    const schema = filters('ListItAssignmentsQuerySchema');
    const page = readFileSync(resolve(HERE, 'pages/CustodyPage.tsx'), 'utf8');
    const request = /const params = useMemo\(\s*\(\) => \(\{([\s\S]*?)\}\),\s*\[paramsKey\]/;
    const sent = [...(request.exec(page)?.[1] ?? '').matchAll(/(\w+):/g)]
      .map((match) => match[1] as string)
      // The sort travels on the shared pagination schema, not the register's own.
      .filter((key) => key !== 'sortBy' && key !== 'sortDir');
    // The scan must not silently match nothing: the column filters are all found.
    expect(sent).toEqual(
      expect.arrayContaining([
        'search',
        'categoryId',
        'assetName',
        'assignedFrom',
        'assignedTo',
        'returnedFrom',
        'returnedTo',
        'overdue',
        'receipt',
        // «حالة المستلِم» — the dashboard's «أصول مع موظفين تركوا العمل», opened as a list.
        'holderExited',
        // Department custody (2026-11-19) — and a person's «عهد إدارات وقّع عليها» link.
        'holderKind',
        'departmentId',
        'locationId',
        'responsibleEmployeeId',
      ]),
    );
    for (const field of sent) {
      expect(schema, `${field} is not a declared custody register filter`).toContain(`${field}:`);
    }
  });

  // The same guard over the asset list's own request — «الضمان» joined it for the dashboard.
  it('asset register: every filter it sends, «الضمان» among them, is one the API declares', () => {
    const schema = filters('ListItAssetsQuerySchema');
    const page = readFileSync(resolve(HERE, 'pages/AssetsListPage.tsx'), 'utf8');
    const request = /const params = useMemo\(\s*\(\) => \(\{([\s\S]*?)\}\),\s*\[paramsKey\]/;
    const sent = [...(request.exec(page)?.[1] ?? '').matchAll(/(\w+):/g)]
      .map((match) => match[1] as string)
      .filter((key) => !['page', 'pageSize', 'sortBy', 'sortDir'].includes(key));
    expect(sent).toEqual(
      expect.arrayContaining([
        'search',
        'status',
        'categoryId',
        'branchId',
        'warrantyEndsWithinDays',
        // Department custody (2026-11-19): «جهة الاستلام», «الإدارة», «الموقع».
        'holderKind',
        'holderDepartmentId',
        'locationId',
      ]),
    );
    for (const field of sent) {
      expect(schema, `${field} is not a declared asset filter`).toContain(`${field}:`);
    }
  });

  // The dashboard's two filters are the request its query builder writes.
  it('dashboard: the categories and the branch, as its query schema names them', () => {
    const schema =
      /ItDashboardQuerySchema = z\s*\.object\(\{([\s\S]*?)\}\)/.exec(CONTRACTS)?.[1] ?? '';
    expect(schema).toContain('categoryId: listQuery(objectId())');
    expect(schema).toContain('branchId:');
    const lib = readFileSync(resolve(HERE, 'lib/it-dashboard.ts'), 'utf8');
    expect(lib).toContain('{ categoryId: writeCategoryIds(categoryIds) }');
    expect(lib).toContain('{ branchId }');
  });

  // Every filter the queue's FilterBar and its three saved views send. `mine` and `breached` are
  // the two that matter most: `mine` is what makes the requester view a server answer rather than
  // a client-side guess (FR-8), and `breached` reads the STAMPS rather than recomputing a clock.
  it('tickets: the queue filters and the two saved views', () => {
    const schema = filters('ListItTicketsQuerySchema');
    for (const field of [
      'search',
      'status',
      'categoryId',
      'priorityId',
      'mine',
      'breached',
      'active',
    ]) {
      expect(schema, `${field} is not a declared ticket filter`).toContain(`${field}:`);
    }
  });
});

// ADR-019 rule 5, pinned at the seam rather than left to reviewer attention. The failure this
// guards is silent: a picker that loads a page of a growth catalog works perfectly until the
// catalog passes MAX_PAGE_SIZE, then quietly stops showing some records.
describe('growth catalogs are searched, never loaded', () => {
  /**
   * Strip comments before scanning. A doc comment that MENTIONS the forbidden pattern — as
   * `SparePartPicker` does, explaining what it replaced — is not the forbidden pattern, and a
   * scan that cannot tell the difference fails on prose while missing nothing real.
   */
  const code = (file: string): string =>
    readFileSync(resolve(HERE, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');

  const CLIENT_FILES = ['components/SparePartPicker.tsx', 'components/AssetPicker.tsx'].map(code);

  it('the API offers `search` on every catalog a picker reads', () => {
    for (const [name, source] of [
      ['spare parts', PART_REPOSITORY],
      ['assets', ASSET_SERVICE],
    ] as const) {
      expect(source, `${name} must accept a server-side search`).toContain('query.search');
    }
  });

  it('the pickers send it, and hold no catalog of their own', () => {
    for (const source of CLIENT_FILES) {
      expect(source).toContain('pageSize: PAGE_SIZE');
      expect(source, 'a picker must not load a page of the catalog').not.toContain('pageSize: 100');
    }
  });

  // The parts dialog is where the regression would land: it needs each part's on-hand level, and
  // loading the catalog to get it is exactly the shortcut ADR-019 forbids.
  it('the completion dialog picks parts rather than listing them', () => {
    const dialog = code('components/MaintenanceOrderDialogs.tsx');
    expect(dialog).toContain('SparePartPicker');
    expect(dialog).not.toContain('pageSize: 100');
    expect(dialog, 'the dialog must not hold the catalog to name a part').not.toContain(
      'useItSpareParts',
    );
  });
});

describe('people ride IT’s grants, never HR’s', () => {
  const route = (router: string): string =>
    new RegExp(`export const ${router} = [\\s\\S]*?\\n};`).exec(PEOPLE_ROUTES)?.[0] ?? '';

  // Three registers name holders — the assets, the lines and the consumables — and since
  // 2026-11-17 each has its own read grant: ANY of the three opens the people (`authorizeAny`), so
  // a lines or store keeper finds whom to hand a line or a mouse to without the assets.
  it('the people register rides ANY register’s read grant — each already names every holder', () => {
    const people = route('buildItPeopleRouter');
    expect(people.match(/authorizeAny\(\.\.\.IT_PEOPLE_GRANTS\)/g)).toHaveLength(2);
    expect(people).not.toMatch(/authorize\('/u);
    const controller = readFileSync(resolve(API_SRC, 'people/people.controller.ts'), 'utf8');
    const grants = (source: string): string[] =>
      [
        ...(/IT_PEOPLE_GRANTS[^=]*=\s*\[([^\]]*)\]/.exec(source)?.[1] ?? '').matchAll(/'([^']+)'/g),
      ].map((m) => m[1] ?? '');
    expect(grants(controller)).toEqual(['itAsset.view', 'itMobileLine.view', 'itConsumable.view']);
    // …a person found when ANY held grant reaches them, each in its own scope — never one key's
    // units standing for the others'.
    expect(controller).toMatch(
      /IT_PEOPLE_GRANTS\.filter\(\(key\) => hasPermission\(ctx, key\)\)\.map\(/u,
    );
    const service = readFileSync(resolve(API_SRC, 'people/people.service.ts'), 'utf8');
    expect(service.match(/anyOfScopes: scopes/g)).toHaveLength(2);
    // The holder box asks under the very same rule, so it neither offers a search the server
    // refuses nor hides one it allows.
    const picker = readFileSync(resolve(HERE, 'components/EmployeePicker.tsx'), 'utf8');
    expect(grants(picker)).toEqual(grants(controller));
    expect(picker).toContain('handOver ? IT_RECIPIENT_GRANTS : IT_PEOPLE_GRANTS');
    expect(picker).toContain('employeePickerGrants(handOver).some((grant) => can(grant))');
  });

  // «صاحب صلاحية التسليم» (owner, 2026-11-18): a hand-over's box — in every branch — opens on the
  // ACT's grant, any register's «تسليم», not on a read grant and not on a new key. The box asks
  // under the very grants the route checks, so it neither offers a search the server refuses nor
  // says «no access» to a keeper the server would answer.
  it('a hand-over’s box rides ANY register’s hand-over grant — the route’s, the box’s, the same', () => {
    const people = route('buildItPeopleRouter');
    const block = /router\.get\(\s*'\/recipients',[\s\S]*?\);/u.exec(people)?.[0] ?? '';
    expect(block).toContain('asyncHandler(listItRecipients)');
    const gate = /authorizeAny\(([^)]*)\)/u.exec(block)?.[1] ?? '';
    const controller = readFileSync(resolve(API_SRC, 'people/people.controller.ts'), 'utf8');
    const literal = (source: string): string[] =>
      [...source.matchAll(/'([^']+)'/g)].map((m) => m[1] ?? '');
    // Either the keys written in the gate, or the constant it spreads, read where it is declared.
    const spread = /^\s*\.\.\.(\w+)\s*$/u.exec(gate)?.[1];
    const routeGrants =
      spread === undefined
        ? literal(gate)
        : literal(
            new RegExp(`export const ${spread}\\b[^=]*=\\s*\\[([^\\]]*)\\]`).exec(
              controller,
            )?.[1] ?? '',
          );
    expect(routeGrants).toEqual(['itAsset.assign', 'itMobileLine.assign', 'itConsumable.assign']);
    const picker = readFileSync(resolve(HERE, 'components/EmployeePicker.tsx'), 'utf8');
    const boxGrants = literal(
      /export const IT_RECIPIENT_GRANTS = \[([^\]]*)\]/u.exec(picker)?.[1] ?? '',
    );
    expect(boxGrants).toEqual(routeGrants);
    // …asked under its own key, apart from the scoped search's.
    expect(picker).toContain("listKey('it', 'recipientSearch', { search })");
    expect(picker).toContain('api.searchRecipients(search)');
  });

  it('the technicians ride the help desk’s work grants — a requester does not get the list', () => {
    expect(route('buildItTechniciansRouter')).toContain(
      "authorizeAny('itTicket.assign', 'itTicket.edit')",
    );
  });

  it('and no IT route asks for an HR permission', () => {
    expect(PEOPLE_ROUTES).not.toMatch(/employee\.(view|edit)/);
  });
});

// «المواقع» (2026-11-19) — each branch's places: the catalogs tab and its writes on the catalogs'
// own grant, the pickers' names on any IT read that opens one. Found through the manifest, as the
// consumables' routers are.
describe('the places the IT client calls exist on the API, on the grants it expects', () => {
  const LOCATION_ROUTES = existsSync(resolve(API_SRC, 'locations/location.routes.ts'))
    ? read('locations/location.routes.ts')
    : '';
  const gates = (verb: string, path: string): string[] => {
    const route =
      new RegExp(`router\\.${verb}\\(\\s*'${path}'[\\s\\S]*?\\);`).exec(LOCATION_ROUTES)?.[0] ?? '';
    return [...route.matchAll(/authorize(?:Any)?\(([^)]*)\)/g)].flatMap((m) =>
      [...(m[1] ?? '').matchAll(/'([^']+)'/g)].flatMap((k) => (k[1] ? [k[1]] : [])),
    );
  };

  it('mounts `/it/locations` and declares the five routes the client calls', () => {
    expect(MANIFEST).toContain("prefix: '/it/locations'");
    expect(declared(LOCATION_ROUTES)).toEqual(
      new Set(['get /', 'get /options', 'get /branch-targets', 'post /', 'patch /:id']),
    );
    // Literal segments before `/:id`, so `/options` is never read as an id.
    expect(LOCATION_ROUTES.indexOf("'/options',")).toBeLessThan(LOCATION_ROUTES.indexOf("'/:id',"));
    expect(CLIENT).toContain('getPage<ItLocationDto>(`/it/locations${buildQuery(params)}`)');
    expect(CLIENT).toContain(
      'get<ItLocationOptionDto[]>(`/it/locations/options${buildQuery({ includeInactive: true })}`)',
    );
    expect(CLIENT).toContain("get<ItMoveTargetsDto>('/it/locations/branch-targets')");
    expect(CLIENT).toContain("post<ItLocationDto>('/it/locations', body)");
    expect(CLIENT).toContain('patch<ItLocationDto>(`/it/locations/${id}`, body)');
    // Retired, never deleted (FR-11).
    expect(CLIENT).not.toContain("del<void>('/it/locations");
  });

  it('the tab and every write ride `itCatalog.manage`; the names, any IT read', () => {
    expect(gates('get', '/')).toEqual(['itCatalog.manage']);
    expect(gates('get', '/branch-targets')).toEqual(['itCatalog.manage']);
    expect(gates('post', '/')).toEqual(['itCatalog.manage']);
    expect(gates('patch', '/:id')).toEqual(['itCatalog.manage']);
    expect(gates('get', '/options').sort()).toEqual([
      'itAsset.view',
      'itCatalog.manage',
      'itConsumable.view',
    ]);
  });

  it('the tab sends only the filters its query declares', () => {
    const CONTRACTS = readFileSync(
      resolve(HERE, '../../../../../packages/contracts/src/modules/it.ts'),
      'utf8',
    );
    const schema =
      /ListItLocationsQuerySchema = PaginationQuerySchema\.extend\(\{([\s\S]*?)\}\)/.exec(
        CONTRACTS,
      )?.[1] ?? '';
    const tab = readFileSync(resolve(HERE, 'components/LocationsTab.tsx'), 'utf8');
    const params = /const params = \{([\s\S]*?)\n {2}\};/.exec(tab)?.[1] ?? '';
    const sent = [...params.matchAll(/\{ (\w+)[: ]/g)].map((m) => m[1] as string);
    expect(sent).toEqual(['branchId', 'isActive', 'search']);
    for (const field of sent) expect(schema, field).toContain(`${field}:`);
  });
});
