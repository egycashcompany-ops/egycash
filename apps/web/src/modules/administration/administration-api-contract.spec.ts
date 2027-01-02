// The UI → API seam, checked against the API itself (IT's `it-api-contract.spec.ts` shape).
//
// The integration suites prove the API works and the screen specs prove the screens render; what
// neither proves is that the screens call the endpoints the API actually serves — a typo in a
// path, a wrong verb, or a sort field the API ignores all typecheck, lint and render perfectly, and
// fail only when a real reader clicks. So this reads the module's route files and services from
// `apps/api` and the module's client calls from here, and asserts they agree. Source-level on
// purpose: no database, no server, no network.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ADMINISTRATION_PURCHASE_REQUEST_SORTS,
  ADMINISTRATION_WRITABLE_WAREHOUSE_DOCUMENTS,
} from '@ecms/contracts';
import { ITEM_PICKER_GRANTS } from './components/ItemPicker';
import { CATEGORY_READ_KEYS } from './components/CatalogSelect';
import { SUPPLIER_PICKER_GRANT } from './components/SupplierPicker';
import { WAREHOUSE_PICKER_GRANT, WRITABLE_WAREHOUSE_GRANTS } from './components/WarehousePicker';

const HERE = dirname(fileURLToPath(import.meta.url));
const API = resolve(HERE, '../../../../api/src/modules/administration');
const read = (path: string): string => readFileSync(resolve(API, path), 'utf8');
const client = (path: string): string => readFileSync(resolve(HERE, 'api', path), 'utf8');

const MANIFEST = read('administration.module.ts');
const CATALOG_CLIENT = client('catalog-api.ts');
const WAREHOUSE_CLIENT = client('warehouses-api.ts');
const PEOPLE_CLIENT = client('people-api.ts');
const SUPPLIER_CLIENT = client('suppliers-api.ts');
const REQUEST_CLIENT = client('purchase-requests-api.ts');
const RFQ_CLIENT = client('rfqs-api.ts');
const POLICY_CLIENT = client('procurement-policy-api.ts');
const ORDER_CLIENT = client('purchase-orders-api.ts');
const STOCK_CLIENT = client('stock-api.ts');
const ADJUSTMENT_CLIENT = client('stock-adjustments-api.ts');
const OPENING_CLIENT = client('opening-balances-api.ts');
const RECEIPT_CLIENT = client('goods-receipts-api.ts');
const RETURN_CLIENT = client('supplier-returns-api.ts');
const MATERIAL_CLIENT = client('material-requests-api.ts');
const ISSUE_CLIENT = client('stock-issues-api.ts');
const TAKEN_BACK_CLIENT = client('stock-returns-api.ts');
const REPORTS_CLIENT = client('reports-api.ts');

/** The verb + path pairs a router declares, e.g. `get /:id`. */
const declared = (routes: string): Set<string> => {
  const found = new Set<string>();
  for (const match of routes.matchAll(/router\.(get|post|patch|put|delete)\(\s*'([^']+)'/gu)) {
    found.add(`${match[1] as string} ${match[2] as string}`);
  }
  return found;
};

/** The fields a service's list sorts on (`sortableFields: [...]`). */
const sortable = (service: string): string[] => {
  const block = /sortableFields: \[([^\]]*)\]/u.exec(service)?.[1] ?? '';
  return [...block.matchAll(/'([^']+)'/gu)].map((m) => m[1] as string);
};

describe('every endpoint the module’s client calls exists on the API', () => {
  it('mounts the twenty routers the client targets', () => {
    for (const prefix of [
      '/administration/catalog-items',
      '/administration/item-categories',
      '/administration/items',
      '/administration/warehouses',
      '/administration/people',
      '/administration/suppliers',
    ]) {
      expect(MANIFEST, prefix).toContain(`prefix: '${prefix}'`);
    }
    // Prettier wraps the purchase requests' mount onto lines of its own (P2.W1), the policy's (P3.W3),
    // the purchase orders' (P4.W1), the stock's two (P5.W1a), the adjustments' (P5.W1b), the opening
    // balances' (P5.W2), the goods receipts' (P5.W3a), the supplier returns' (P5.W4a), the material
    // requests' (P6.W1a), the stock issues' (P6.W3a) and the stock returns' (P6.W4a), and may the RFQs'
    // (P3.W1).
    expect(MANIFEST).toMatch(/prefix: '\/administration\/purchase-requests',\s*router:/u);
    expect(MANIFEST).toMatch(/prefix: '\/administration\/rfqs',\s*router:/u);
    expect(MANIFEST).toMatch(/prefix: '\/administration\/procurement-policy',\s*router:/u);
    expect(MANIFEST).toMatch(/prefix: '\/administration\/purchase-orders',\s*router:/u);
    expect(MANIFEST).toMatch(
      /prefix: '\/administration\/stock-balances',\s*router: buildAdministrationStockBalancesRouter\(\)/u,
    );
    expect(MANIFEST).toMatch(
      /prefix: '\/administration\/stock-movements',\s*router: buildAdministrationStockMovementsRouter\(\)/u,
    );
    expect(MANIFEST).toMatch(
      /prefix: '\/administration\/stock-adjustments',\s*router: buildAdministrationStockAdjustmentsRouter\(\)/u,
    );
    expect(MANIFEST).toMatch(
      /prefix: '\/administration\/opening-balances',\s*router: buildAdministrationOpeningBalancesRouter\(\)/u,
    );
    expect(MANIFEST).toMatch(
      /prefix: '\/administration\/goods-receipts',\s*router: buildAdministrationGoodsReceiptsRouter\(\)/u,
    );
    expect(MANIFEST).toMatch(
      /prefix: '\/administration\/supplier-returns',\s*router: buildAdministrationSupplierReturnsRouter\(\)/u,
    );
    expect(MANIFEST).toMatch(
      /prefix: '\/administration\/material-requests',\s*router: buildAdministrationMaterialRequestsRouter\(\)/u,
    );
    expect(MANIFEST).toMatch(
      /prefix: '\/administration\/stock-issues',\s*router: buildAdministrationStockIssuesRouter\(\)/u,
    );
    expect(MANIFEST).toMatch(
      /prefix: '\/administration\/stock-returns',\s*router: buildAdministrationStockReturnsRouter\(\)/u,
    );
    // The two cards and the integrity report (P5.W6b).
    expect(MANIFEST).toMatch(
      /prefix: '\/administration\/reports',\s*router: buildAdministrationReportsRouter\(\)/u,
    );
  });

  it('units: list, create, update — no delete — and the client calls exactly those', () => {
    expect(declared(read('catalog/catalog-items/catalog-item.routes.ts'))).toEqual(
      new Set(['get /', 'post /', 'patch /:id']),
    );
    expect(CATALOG_CLIENT).toContain(
      "`/administration/catalog-items${buildQuery({ ...params, kind: 'unit' })}`",
    );
    expect(CATALOG_CLIENT).toContain(
      "post<AdministrationCatalogItemDto>('/administration/catalog-items'",
    );
    expect(CATALOG_CLIENT).toContain(
      'patch<AdministrationCatalogItemDto>(`/administration/catalog-items/${id}`',
    );
  });

  it('item categories: list, create, update — no delete', () => {
    expect(declared(read('catalog/item-categories/item-category.routes.ts'))).toEqual(
      new Set(['get /', 'post /', 'patch /:id']),
    );
    expect(CATALOG_CLIENT).toContain('`/administration/item-categories${buildQuery(params)}`');
    expect(CATALOG_CLIENT).toContain(
      "post<AdministrationItemCategoryDto>('/administration/item-categories'",
    );
    expect(CATALOG_CLIENT).toContain(
      'patch<AdministrationItemCategoryDto>(`/administration/item-categories/${id}`',
    );
  });

  it('items: list, one, create, update — no delete', () => {
    expect(declared(read('catalog/items/item.routes.ts'))).toEqual(
      new Set(['get /', 'get /:id', 'post /', 'patch /:id']),
    );
    expect(CATALOG_CLIENT).toContain('`/administration/items${buildQuery(params)}`');
    expect(CATALOG_CLIENT).toContain('get<AdministrationItemDto>(`/administration/items/${id}`)');
    expect(CATALOG_CLIENT).toContain("post<AdministrationItemDto>('/administration/items'");
    expect(CATALOG_CLIENT).toContain('patch<AdministrationItemDto>(`/administration/items/${id}`');
  });

  it('warehouses: list, the branch options and the writable stores before `/:id`, one, create, update — no delete', () => {
    const routes = read('warehouses/warehouses/warehouse.routes.ts');
    expect(declared(routes)).toEqual(
      new Set([
        'get /',
        'get /branch-options',
        'get /writable',
        'get /:id',
        'post /',
        'patch /:id',
      ]),
    );
    // A literal segment registered after '/:id' would be swallowed by the id matcher — and 400.
    const registered = (path: string): number =>
      routes.search(new RegExp(`router\\.get\\(\\s*'${path}'`, 'u'));
    for (const path of ['/branch-options', '/writable']) {
      expect(registered(path), path).toBeGreaterThan(-1);
      expect(registered(path), path).toBeLessThan(registered('/:id'));
    }
    expect(WAREHOUSE_CLIENT).toContain('`/administration/warehouses${buildQuery(params)}`');
    expect(WAREHOUSE_CLIENT).toContain("'/administration/warehouses/branch-options'");
    // The stores a stock document may be written for (P5.W1c): the server asks for whom, by this name.
    expect(WAREHOUSE_CLIENT).toContain(
      '`/administration/warehouses/writable${buildQuery({ for: of })}`',
    );
    expect(WAREHOUSE_CLIENT).toContain(
      "post<AdministrationWarehouseDto>('/administration/warehouses'",
    );
    expect(WAREHOUSE_CLIENT).toContain(
      'patch<AdministrationWarehouseDto>(`/administration/warehouses/${id}`',
    );
    // One store, re-read after a stale save.
    expect(WAREHOUSE_CLIENT).toContain(
      'get<AdministrationWarehouseDto>(`/administration/warehouses/${id}`)',
    );
    // The department options are the platform's own reference read, not another module's — with
    // the retired units only to name the one a store already points at, as the platform's options
    // read takes it (`?includeInactive=true`).
    expect(WAREHOUSE_CLIENT).toContain(
      "`/platform/departments/options${includeInactive ? '?includeInactive=true' : ''}`",
    );
    const orgUnitHttp = readFileSync(
      resolve(HERE, '../../../../api/src/platform/organization/shared/org-unit.http.ts'),
      'utf8',
    );
    expect(orgUnitHttp).toContain("includeInactive: z.enum(['true', 'false']).optional()");
    expect(WAREHOUSE_CLIENT).not.toMatch(/modules\/(?!administration)/u);
  });

  it('people: the keeper picker’s search, read-only', () => {
    expect(declared(read('people/people.routes.ts'))).toEqual(
      new Set(['get /', 'get /:employeeId']),
    );
    expect(PEOPLE_CLIENT).toContain(
      '`/administration/people${buildQuery({ for: of, search, pageSize: PEOPLE_PICKER_ROWS })}`',
    );
  });

  it('suppliers: list, one, create, update, and a paper’s link, bytes and removal — no supplier delete', () => {
    expect(declared(read('procurement/suppliers/supplier.routes.ts'))).toEqual(
      new Set([
        'get /',
        'get /:id',
        'post /',
        'patch /:id',
        'post /:id/attachments',
        'get /:id/attachments/:attachmentId',
        'delete /:id/attachments/:attachmentId',
      ]),
    );
    expect(SUPPLIER_CLIENT).toContain('`/administration/suppliers${buildQuery(params)}`');
    expect(SUPPLIER_CLIENT).toContain(
      'get<AdministrationSupplierDetailDto>(`/administration/suppliers/${id}`)',
    );
    expect(SUPPLIER_CLIENT).toContain(
      "post<AdministrationSupplierDetailDto>('/administration/suppliers'",
    );
    expect(SUPPLIER_CLIENT).toContain(
      'patch<AdministrationSupplierDetailDto>(`/administration/suppliers/${id}`',
    );
    // A paper: multipart, the file part named `file`, with the text fields the contract reads.
    expect(SUPPLIER_CLIENT).toContain('`/administration/suppliers/${id}/attachments`');
    for (const part of ["form.append('file', file)", "form.append('label', label)"]) {
      expect(SUPPLIER_CLIENT, part).toContain(part);
    }
    expect(SUPPLIER_CLIENT).toContain("form.append('version', String(version))");
    expect(SUPPLIER_CLIENT).toContain(
      'fetchBlob(`/administration/suppliers/${id}/attachments/${attachmentId}`)',
    );
    // The one DELETE removes a paper's link, its version in the query (a DELETE has no body).
    expect(SUPPLIER_CLIENT).toContain(
      '`/administration/suppliers/${id}/attachments/${attachmentId}${buildQuery({ version })}`',
    );
    expect(SUPPLIER_CLIENT.match(/\bdel</gu)).toHaveLength(1);
  });

  it('purchase requests: the register and its counts, the record, a draft’s create and edit, each act, what awaits a decision or sourcing and the files — no request deleted (P2.W1, P2.W2, P3.W1)', () => {
    const routes = read('procurement/purchase-requests/purchase-request.routes.ts');
    const served = declared(routes);
    // What P2.W1 calls, P2.W2's — the summary, the awaiting-decision list and the files — and
    // P3.W1's awaiting-sourcing list.
    for (const route of [
      'get /',
      'get /summary',
      'get /awaiting-decision',
      'get /awaiting-sourcing',
      'get /:id',
      'post /',
      'patch /:id',
      'post /:id/submit',
      'post /:id/decide',
      'post /:id/return',
      'post /:id/cancel',
      'post /:id/cancel-remainder',
      'post /:id/attachments',
      'get /:id/attachments/:attachmentId',
      'delete /:id/attachments/:attachmentId',
    ]) {
      expect(served.has(route), route).toBe(true);
    }
    expect([...served].filter((route) => route.startsWith('delete ')).sort()).toEqual([
      'delete /:id/attachments/:attachmentId',
    ]);
    expect(REQUEST_CLIENT).toContain('`/administration/purchase-requests${buildQuery(params)}`');
    expect(REQUEST_CLIENT).toContain(
      'get<AdministrationPurchaseRequestDetailDto>(`/administration/purchase-requests/${id}`)',
    );
    expect(REQUEST_CLIENT).toContain(
      "post<AdministrationPurchaseRequestDetailDto>('/administration/purchase-requests', body)",
    );
    expect(REQUEST_CLIENT).toContain(
      'patch<AdministrationPurchaseRequestDetailDto>(`/administration/purchase-requests/${id}`, body)',
    );
    // Each act's verb with its path, as the create and the edit are pinned whole: a wrong verb
    // is the API's 404.
    for (const act of ['submit', 'decide', 'return', 'cancel', 'cancel-remainder']) {
      expect(REQUEST_CLIENT, act).toMatch(
        new RegExp(
          `post<[^>]+>\\(\\s*\`/administration/purchase-requests/\\$\\{id\\}/${act}\``,
          'u',
        ),
      );
    }
    // A decision or a return by a caller who may act but not read answers 204, no body (P2.4).
    expect(read('procurement/purchase-requests/purchase-request.controller.ts')).toContain(
      'noContent(res)',
    );
    expect(
      REQUEST_CLIENT.match(/AdministrationPurchaseRequestDetailDto \| undefined/gu),
    ).toHaveLength(6);
    // P2.W2: the grouped counts and what awaits a decision, each with its query.
    expect(REQUEST_CLIENT).toContain(
      '`/administration/purchase-requests/summary${buildQuery(params)}`',
    );
    expect(REQUEST_CLIENT).toContain(
      '`/administration/purchase-requests/awaiting-decision${buildQuery(params)}`',
    );
    // P3.W1: what the reader may still source — a literal segment the API registers before
    // `/:id`, which would read it as an id and answer 400.
    expect(REQUEST_CLIENT).toContain(
      '`/administration/purchase-requests/awaiting-sourcing${buildQuery(params)}`',
    );
    const registered = (path: string): number =>
      routes.search(new RegExp(`router\\.get\\(\\s*'${path}'`, 'u'));
    expect(registered('/awaiting-sourcing')).toBeGreaterThan(-1);
    expect(registered('/awaiting-sourcing')).toBeLessThan(registered('/:id'));
    // A file: multipart, the file part named `file`, with the text fields the contract reads.
    expect(REQUEST_CLIENT).toContain('`/administration/purchase-requests/${id}/attachments`');
    for (const part of [
      "form.append('file', file)",
      "form.append('label', label)",
      "form.append('version', String(version))",
    ]) {
      expect(REQUEST_CLIENT, part).toContain(part);
    }
    expect(REQUEST_CLIENT).toContain(
      'fetchBlob(`/administration/purchase-requests/${id}/attachments/${attachmentId}`)',
    );
    // The one DELETE removes a file's link, its version in the query; no request is deleted.
    expect(REQUEST_CLIENT).toContain(
      '`/administration/purchase-requests/${id}/attachments/${attachmentId}${buildQuery({ version })}`',
    );
    expect(REQUEST_CLIENT.match(/\bdel</gu)).toHaveLength(1);
  });

  it('requests for quotation: the register, one, a draft’s create and edit, each act and the print — none deleted (P3.W1)', () => {
    // Asked one by one, never as the router's whole list: the quotations' routes are at the same
    // address (P3.4), and the next case holds them.
    const served = declared(read('procurement/rfqs/rfq.routes.ts'));
    for (const route of [
      'get /',
      'get /:id',
      'post /',
      'patch /:id',
      'post /:id/issue',
      'post /:id/close-bidding',
      'post /:id/cancel',
      'post /:id/print',
    ]) {
      expect(served.has(route), route).toBe(true);
    }
    expect(RFQ_CLIENT).toContain(
      'getPage<AdministrationRfqDto>(`/administration/rfqs${buildQuery(params)}`)',
    );
    expect(RFQ_CLIENT).toContain('get<AdministrationRfqDetailDto>(`/administration/rfqs/${id}`)');
    expect(RFQ_CLIENT).toContain(
      "post<AdministrationRfqDetailDto | undefined>('/administration/rfqs', body)",
    );
    expect(RFQ_CLIENT).toContain(
      'patch<AdministrationRfqDetailDto | undefined>(`/administration/rfqs/${id}`, body)',
    );
    for (const act of ['issue', 'close-bidding', 'cancel', 'print']) {
      expect(RFQ_CLIENT, act).toMatch(
        new RegExp(`post<.+>\\(\\s*\`/administration/rfqs/\\$\\{id\\}/${act}\``, 'u'),
      );
    }
    // Every write answers 204 to a caller who may write and not read, the create's, the award's and
    // the signed copy's two included; the print writes nothing, so it always answers the paper of
    // the kind it asked for.
    expect(read('procurement/rfqs/rfq.controller.ts')).toContain('noContent(res)');
    expect(RFQ_CLIENT.match(/Promise<AdministrationRfqDetailDto \| undefined>/gu)).toHaveLength(8);
    expect(RFQ_CLIENT).toContain(
      "Promise<Extract<AdministrationRfqPaperDto, { kind: TBody['kind'] }>>",
    );
  });

  it('a quotation: its file, its recording, its edit, its replacement and its withdrawal, then the comparison and its export, the award and the signed copy (P3.W2)', () => {
    const served = declared(read('procurement/rfqs/rfq.routes.ts'));
    for (const route of [
      'get /:id/quotations',
      'post /:id/quotations',
      'post /:id/quotations/file',
      'patch /:id/quotations/:quotationId',
      'post /:id/quotations/:quotationId/file',
      'get /:id/quotations/:quotationId/file',
      'post /:id/quotations/:quotationId/withdraw',
      'get /:id/comparison',
      'get /:id/comparison/export',
      'post /:id/award',
      'get /:id/award-signed-copy',
      'post /:id/award-signed-copy',
      'delete /:id/award-signed-copy',
    ]) {
      expect(served.has(route), route).toBe(true);
    }
    const quotations = '`/administration/rfqs/${rfqId}/quotations';
    for (const call of [
      `get<AdministrationQuotationDto[]>(${quotations}\`)`,
      `post<AdministrationQuotationDto | undefined>(${quotations}\`, body)`,
      `${quotations}/file\``,
      `${quotations}/\${quotationId}\``,
      `${quotations}/\${quotationId}/file\``,
      `fetchBlob(${quotations}/\${quotationId}/file\`)`,
      `${quotations}/\${quotationId}/withdraw\``,
      'get<AdministrationRfqComparisonDto>(`/administration/rfqs/${rfqId}/comparison`)',
      '`/administration/rfqs/${id}/comparison/export`',
      'post<AdministrationRfqDetailDto | undefined>(`/administration/rfqs/${id}/award`, body)',
      'fetchBlob(`/administration/rfqs/${id}/award-signed-copy`)',
    ]) {
      expect(RFQ_CLIENT, call).toContain(call);
    }
    // No route reads one quotation, and none deletes one: it is withdrawn.
    expect(served.has('get /:id/quotations/:quotationId')).toBe(false);
    expect(served.has('delete /:id/quotations/:quotationId')).toBe(false);
    // The four that write one answer 204 to who may write and not read; an upload always answers.
    expect(RFQ_CLIENT.match(/Promise<AdministrationQuotationDto \| undefined>/gu)).toHaveLength(4);
    expect(RFQ_CLIENT).toContain('Promise<AdministrationQuotationUploadDto>');
    // The upload's fields are strict and none: a version beside its file would be refused.
    const uploading = RFQ_CLIENT.slice(
      RFQ_CLIENT.indexOf('export const uploadQuotationFile'),
      RFQ_CLIENT.indexOf('export const updateQuotation'),
    );
    expect(uploading.match(/form\.append\(/gu)).toHaveLength(1);
    // The one DELETE takes off the signed copy's link, its version in the query.
    expect(RFQ_CLIENT.match(/\bdel</gu)).toHaveLength(1);
    expect(RFQ_CLIENT).toMatch(
      /del<AdministrationRfqDetailDto \| undefined>\(\s*`\/administration\/rfqs\/\$\{id\}\/award-signed-copy\$\{buildQuery\(\{ version \}\)\}`/u,
    );
  });

  it('the procurement policy: its read, the bands’ save and the signatories’ own — one policy, no id (P3.W3)', () => {
    expect(declared(read('procurement/procurement-policy/procurement-policy.routes.ts'))).toEqual(
      new Set(['get /', 'patch /', 'patch /signatories']),
    );
    expect(POLICY_CLIENT).toContain(
      "get<AdministrationProcurementPolicyDto>('/administration/procurement-policy')",
    );
    expect(POLICY_CLIENT).toContain(
      "patch<AdministrationProcurementPolicyDto>('/administration/procurement-policy', body)",
    );
    expect(POLICY_CLIENT).toContain(
      "patch<void>('/administration/procurement-policy/signatories', body)",
    );
    // The bands' save answers the policy; the signatories' answers nothing, so the client reads no
    // body of it (P3 plan §4.1).
    const controller = read('procurement/procurement-policy/procurement-policy.controller.ts');
    const answerOf = (handler: string): string =>
      controller.slice(controller.indexOf(`export const ${handler} = `)).split('\n};')[0] ?? '';
    expect(answerOf('updateAdministrationProcurementPolicy')).toContain(
      'ok(res, toAdministrationProcurementPolicyDto(',
    );
    expect(answerOf('updateAdministrationSignatories')).toContain('noContent(res)');
  });

  it('the purchase orders: list, what awaits a decision, the export, one, what a draft may take, the create, the edit, the signed copy and each act its screens draw, the short-close with them (P4.W1 to P4.W4, P5.W5b)', () => {
    const routes = read('procurement/purchase-orders/purchase-order.routes.ts');
    const served = declared(routes);
    for (const route of [
      'get /',
      'get /awaiting-decision',
      'get /award',
      'get /export',
      'get /:id',
      'post /',
      'patch /:id',
      'post /:id/submit',
      'post /:id/decide',
      'post /:id/return',
      'post /:id/print',
      'post /:id/issue',
      'get /:id/signed-copy',
      'post /:id/signed-copy',
      'delete /:id/signed-copy',
      'post /:id/cancel',
      'post /:id/close',
      'post /:id/cancel-remainder',
    ]) {
      expect(served.has(route), route).toBe(true);
    }
    // A literal registered after '/:id' would be read as an order's id — and 400.
    const registered = (path: string): number =>
      routes.search(new RegExp(`router\\.get\\(\\s*'${path}'`, 'u'));
    for (const literal of ['/awaiting-decision', '/award', '/export']) {
      expect(registered(literal), literal).toBeGreaterThan(-1);
      expect(registered(literal), literal).toBeLessThan(registered('/:id'));
    }
    for (const call of [
      'getPage<AdministrationPurchaseOrderDto>(`/administration/purchase-orders${buildQuery(params)}`)',
      'get<AdministrationPurchaseOrderDetailDto>(`/administration/purchase-orders/${id}`)',
      '`/administration/purchase-orders/awaiting-decision${buildQuery(params)}`',
      '`/administration/purchase-orders/award${buildQuery(query)}`',
      '`/administration/purchase-orders/export${buildQuery(filters)}`',
      "post<AdministrationPurchaseOrderDetailDto | undefined>('/administration/purchase-orders', body)",
      ...[
        'submit',
        'decide',
        'return',
        'print',
        'issue',
        'cancel',
        'close',
        'cancel-remainder',
      ].map((act) => `\`/administration/purchase-orders/\${id}/${act}\``),
      'fetchBlob(`/administration/purchase-orders/${id}/signed-copy`)',
    ]) {
      expect(ORDER_CLIENT, call).toContain(call);
    }
    expect(ORDER_CLIENT).toMatch(
      /patch<AdministrationPurchaseOrderDetailDto \| undefined>\(\s*`\/administration\/purchase-orders\/\$\{id\}`,/u,
    );
    // A write answers 204 to who may write and not read.
    expect(
      ORDER_CLIENT.match(/post<AdministrationPurchaseOrderDetailDto \| undefined>\(/gu),
    ).toHaveLength(8);
    // The print sends nothing, its body being strict and empty, and always answers its paper.
    expect(ORDER_CLIENT).toContain(
      'post<AdministrationPurchaseOrderPaperDto>(`/administration/purchase-orders/${id}/print`, {})',
    );
    // The export is saved under the name the server gives it, which a download does not read.
    const name = 'purchase-orders-${cairoYmd(new Date())}.csv';
    expect(ORDER_CLIENT).toContain(name);
    expect(read('procurement/purchase-orders/purchase-order-export.ts')).toContain(name);
  });

  it('an order’s signed copy: filed beside its version, and taken off by the one DELETE (P4.W4)', () => {
    const filing = ORDER_CLIENT.slice(
      ORDER_CLIENT.indexOf('export const filePurchaseOrderSignedCopy'),
      ORDER_CLIENT.indexOf('export const removePurchaseOrderSignedCopy'),
    );
    // The route's fields are strict: the file and its version, and nothing else.
    expect([...filing.matchAll(/form\.append\('([^']+)'/gu)].map((m) => m[1])).toEqual([
      'file',
      'version',
    ]);
    expect(filing).toMatch(
      /upload<AdministrationPurchaseOrderDetailDto \| undefined>\(\s*`\/administration\/purchase-orders\/\$\{id\}\/signed-copy`/u,
    );
    expect(ORDER_CLIENT.match(/\bdel</gu)).toHaveLength(1);
    expect(ORDER_CLIENT).toMatch(
      /del<AdministrationPurchaseOrderDetailDto \| undefined>\(\s*`\/administration\/purchase-orders\/\$\{id\}\/signed-copy\$\{buildQuery\(\{ version \}\)\}`/u,
    );
  });

  it('the stock: what each store holds and what moved, and the file of each — read, and nothing else (P5.W1a, P5.W6a)', () => {
    // One list a router, each under the key its pages are guarded by; and its file under another, which
    // each page asks for by its own button.
    const routes = read('warehouses/stock/stock.routes.ts');
    expect([...declared(routes)]).toEqual(['get /', 'get /export']);
    expect(routes.match(/router\.get\(/gu)).toHaveLength(4);
    expect([...routes.matchAll(/authorize\('([^']+)'\)/gu)].map((m) => m[1])).toEqual([
      'administrationStock.view',
      'administrationStock.export',
      'administrationStock.view',
      'administrationStock.export',
    ]);
    expect(STOCK_CLIENT).toContain(
      'getPage<AdministrationStockBalanceDto>(`/administration/stock-balances${buildQuery(params)}`)',
    );
    // Read with its own `meta`, which carries one item's totals.
    expect(STOCK_CLIENT).toMatch(
      /getWithMeta<\s*AdministrationStockMovementDto\[\],\s*AdministrationStockMovementsMeta\s*>\(`\/administration\/stock-movements\$\{buildQuery\(params\)\}`\)/u,
    );
    // The server takes the filters alone, the movements' two days among them, and names both files alike.
    const files = read('warehouses/stock/stock-export.ts');
    expect(files).toContain('${report}-${cairoYmd(new Date())}.csv');
    for (const report of ['stock-balances', 'stock-movements']) {
      expect(files, report).toContain(`'${report}'`);
      expect(STOCK_CLIENT.replace(/\s+/gu, ''), report).toContain(
        `downloadExport(\`/administration/${report}/export\${buildQuery(filters)}\`,\`${report}-\${cairoYmd(newDate())}.csv\`,)`,
      );
    }
    expect(STOCK_CLIENT.match(/`\/administration\//gu)).toHaveLength(4);
    expect(STOCK_CLIENT).not.toMatch(/\b(post|patch|upload|fetchBlob)\b[<(]/u);
  });

  it('the reports: an item’s card and a store’s, the file of each, and the integrity report — read, and nothing else (P5.W6b)', () => {
    const routes = read('reports/report.routes.ts');
    expect([...declared(routes)]).toEqual([
      'get /item-card',
      'get /item-card/export',
      'get /warehouse-card',
      'get /warehouse-card/export',
      'get /stock-integrity',
    ]);
    // The stock's own keys: a card is the stock read another way, and its file is under the export's.
    expect([...routes.matchAll(/authorize\('([^']+)'\)/gu)].map((m) => m[1])).toEqual([
      'administrationStock.view',
      'administrationStock.export',
      'administrationStock.view',
      'administrationStock.export',
      'administrationStock.view',
    ]);
    const flat = REPORTS_CLIENT.replace(/\s+/gu, '');
    // A card is read with its own `meta`, for it is no list and `getPage` would lose the count.
    expect(flat).toContain('awaitgetWithMeta<Card,PageMeta>(path)');
    const files = read('reports/card-export.ts');
    expect(files).toContain('${report}-${code}-${cairoYmd(new Date())}.csv');
    for (const report of ['item-card', 'warehouse-card']) {
      expect(flat, report).toContain(
        `readCard(\`/administration/reports/${report}\${buildQuery(params)}\`)`,
      );
      // The server names the file so, and takes the card's question without its page.
      expect(files, report).toContain(`report: '${report}'`);
      expect(flat, report).toContain(
        `downloadExport(\`/administration/reports/${report}/export\${buildQuery(question)}\`,cardFile('${report}',`,
      );
    }
    // By whose card it is, once one has come, and by the day.
    expect(flat).toContain(
      '`${code===undefined?card:`${card}-${code}`}-${cairoYmd(newDate())}.csv`',
    );
    expect(flat).toContain(
      'get<AdministrationStockIntegrityDto>(`/administration/reports/stock-integrity${buildQuery({warehouseId})}`,)',
    );
    // The branches' names are the platform's own reference read, as the departments' are.
    expect(REPORTS_CLIENT).toContain(
      "get<OrgUnitOptionDto[]>('/platform/branches/options?includeInactive=true')",
    );
    expect(REPORTS_CLIENT.match(/`\/administration\//gu)).toHaveLength(5);
    expect(REPORTS_CLIENT).not.toMatch(/\b(post|patch|upload|fetchBlob)\b[<(]/u);
    expect(REPORTS_CLIENT).not.toMatch(/modules\/(?!administration)/u);
  });

  it('the stock adjustments: list, what awaits a decision, one, a draft written and edited, each act its screens draw, its paper and the paper’s signed copy (P5.W1b, P5.W1c, P5.W6a)', () => {
    const routes = read('warehouses/stock-adjustments/stock-adjustment.routes.ts');
    const served = declared(routes);
    const acts = ['submit', 'decide', 'return', 'cancel'];
    for (const route of [
      'get /',
      'get /awaiting-decision',
      'get /:id',
      'post /',
      'patch /:id',
      ...acts.map((act) => `post /:id/${act}`),
      'post /:id/print',
      'post /:id/attachments',
      'get /:id/attachments/:attachmentId',
      'delete /:id/attachments/:attachmentId',
      'get /:id/signed-copy',
      'post /:id/signed-copy',
      'delete /:id/signed-copy',
    ]) {
      expect(served.has(route), route).toBe(true);
    }
    // A literal registered after '/:id' would be read as an adjustment's id — and 400.
    const registered = (path: string): number =>
      routes.search(new RegExp(`router\\.get\\(\\s*'${path}'`, 'u'));
    expect(registered('/awaiting-decision')).toBeGreaterThan(-1);
    expect(registered('/awaiting-decision')).toBeLessThan(registered('/:id'));
    for (const call of [
      '`/administration/stock-adjustments${buildQuery(params)}`',
      '`/administration/stock-adjustments/awaiting-decision${buildQuery(params)}`',
      'get<AdministrationStockAdjustmentDetailDto>(`/administration/stock-adjustments/${id}`)',
      ...acts.map((act) => `\`/administration/stock-adjustments/\${id}/${act}\``),
    ]) {
      expect(ADJUSTMENT_CLIENT, call).toContain(call);
    }
    // Every write answers 204 to who may write and not read, those of the files and of the signed copy
    // among them.
    const controller = read('warehouses/stock-adjustments/stock-adjustment.controller.ts');
    expect(controller).toMatch(/service\.readable\([^;]+\) === null\) \{\s*noContent\(res\);/u);
    expect(
      ADJUSTMENT_CLIENT.match(/post<AdministrationStockAdjustmentDetailDto \| undefined>\(/gu),
    ).toHaveLength(acts.length + 1);
    expect(ADJUSTMENT_CLIENT).toMatch(
      /post<AdministrationStockAdjustmentDetailDto \| undefined>\(\s*'\/administration\/stock-adjustments',\s*body,?\s*\)/u,
    );
    expect(ADJUSTMENT_CLIENT).toMatch(
      /patch<AdministrationStockAdjustmentDetailDto \| undefined>\(\s*`\/administration\/stock-adjustments\/\$\{id\}`,\s*body,?\s*\)/u,
    );
    // The print sends nothing, its body being strict and empty, and always answers its paper.
    expect(ADJUSTMENT_CLIENT).toContain(
      'post<AdministrationStockAdjustmentPaperDto>(`/administration/stock-adjustments/${id}/print`, {})',
    );
  });

  it('an adjustment’s evidence: a file beside what it is and its draft’s version, its bytes, and its DELETE (P5.W1b)', () => {
    const adding = ADJUSTMENT_CLIENT.slice(
      ADJUSTMENT_CLIENT.indexOf('export const addStockAdjustmentAttachment'),
      ADJUSTMENT_CLIENT.indexOf('export const removeStockAdjustmentAttachment'),
    );
    // The route's fields are strict: the file, what it is and the version, and nothing else.
    expect([...adding.matchAll(/form\.append\('([^']+)'/gu)].map((m) => m[1])).toEqual([
      'file',
      'label',
      'version',
    ]);
    expect(adding).toMatch(
      /upload<AdministrationStockAdjustmentDetailDto \| undefined>\(\s*`\/administration\/stock-adjustments\/\$\{id\}\/attachments`/u,
    );
    expect(ADJUSTMENT_CLIENT).toContain(
      'fetchBlob(`/administration/stock-adjustments/${id}/attachments/${attachmentId}`)',
    );
    // This one and the signed copy's.
    expect(ADJUSTMENT_CLIENT.match(/\bdel</gu)).toHaveLength(2);
    expect(ADJUSTMENT_CLIENT).toMatch(
      /del<AdministrationStockAdjustmentDetailDto \| undefined>\(\s*`\/administration\/stock-adjustments\/\$\{id\}\/attachments\/\$\{attachmentId\}\$\{buildQuery\(\{ version \}\)\}`/u,
    );
  });

  it('the opening balances: list, one, a draft written and edited, its posting and its cancel (P5.W2)', () => {
    const acts = ['post', 'cancel'];
    expect(declared(read('warehouses/opening-balances/opening-balance.routes.ts'))).toEqual(
      new Set([
        'get /',
        'get /:id',
        'post /',
        'patch /:id',
        ...acts.map((act) => `post /:id/${act}`),
        'post /:id/attachments',
        'get /:id/attachments/:attachmentId',
        'delete /:id/attachments/:attachmentId',
      ]),
    );
    for (const call of [
      '`/administration/opening-balances${buildQuery(params)}`',
      'get<AdministrationOpeningBalanceDetailDto>(`/administration/opening-balances/${id}`)',
      ...acts.map((act) => `\`/administration/opening-balances/\${id}/${act}\``),
    ]) {
      expect(OPENING_CLIENT, call).toContain(call);
    }
    // Every write answers 204 to who may write and not read, a file's two among them.
    const controller = read('warehouses/opening-balances/opening-balance.controller.ts');
    expect(controller).toMatch(/service\.readable\([^;]+\) === null\) \{\s*noContent\(res\);/u);
    expect(
      OPENING_CLIENT.match(/post<AdministrationOpeningBalanceDetailDto \| undefined>\(/gu),
    ).toHaveLength(acts.length + 1);
    expect(OPENING_CLIENT).toMatch(
      /post<AdministrationOpeningBalanceDetailDto \| undefined>\(\s*'\/administration\/opening-balances',\s*body,?\s*\)/u,
    );
    expect(OPENING_CLIENT).toMatch(
      /patch<AdministrationOpeningBalanceDetailDto \| undefined>\(\s*`\/administration\/opening-balances\/\$\{id\}`,\s*body,?\s*\)/u,
    );
  });

  it('an opening’s evidence: a file beside what it is and its draft’s version, its bytes, and the one DELETE (P5.W2)', () => {
    const adding = OPENING_CLIENT.slice(
      OPENING_CLIENT.indexOf('export const addOpeningBalanceAttachment'),
      OPENING_CLIENT.indexOf('export const removeOpeningBalanceAttachment'),
    );
    // The route's fields are strict: the file, what it is and the version, and nothing else.
    expect([...adding.matchAll(/form\.append\('([^']+)'/gu)].map((m) => m[1])).toEqual([
      'file',
      'label',
      'version',
    ]);
    expect(adding).toMatch(
      /upload<AdministrationOpeningBalanceDetailDto \| undefined>\(\s*`\/administration\/opening-balances\/\$\{id\}\/attachments`/u,
    );
    expect(OPENING_CLIENT).toContain(
      'fetchBlob(`/administration/opening-balances/${id}/attachments/${attachmentId}`)',
    );
    expect(OPENING_CLIENT.match(/\bdel</gu)).toHaveLength(1);
    expect(OPENING_CLIENT).toMatch(
      /del<AdministrationOpeningBalanceDetailDto \| undefined>\(\s*`\/administration\/opening-balances\/\$\{id\}\/attachments\/\$\{attachmentId\}\$\{buildQuery\(\{ version \}\)\}`/u,
    );
  });

  it('the goods receipts: list and its file, what is due, an order’s, what is left to return of one, one, a draft written and edited, its posting, its cancel, its paper and the paper’s signed copy (P5.W3, P5.W4, P5.W5a, P5.W6a)', () => {
    const routes = read('warehouses/goods-receipts/goods-receipt.routes.ts');
    const served = declared(routes);
    for (const route of [
      'get /',
      'get /export',
      'get /receivable',
      'get /of-order/:id',
      'get /returnable-lines',
      'get /:id',
      'post /',
      'patch /:id',
      'post /:id/post',
      'post /:id/cancel',
      'post /:id/print',
      'post /:id/attachments',
      'get /:id/attachments/:attachmentId',
      'delete /:id/attachments/:attachmentId',
      'get /:id/signed-copy',
      'post /:id/signed-copy',
      'delete /:id/signed-copy',
    ]) {
      expect(served.has(route), route).toBe(true);
    }
    // A literal registered after '/:id' would be read as a receipt's id — and 400.
    const registered = (path: string): number =>
      routes.search(new RegExp(`router\\.get\\(\\s*'${path}'`, 'u'));
    for (const literal of ['/export', '/receivable', '/of-order/:id', '/returnable-lines']) {
      expect(registered(literal), literal).toBeGreaterThan(-1);
      expect(registered(literal), literal).toBeLessThan(registered('/:id'));
    }
    for (const call of [
      '`/administration/goods-receipts${buildQuery(params)}`',
      '`/administration/goods-receipts/export${buildQuery(filters)}`',
      '`/administration/goods-receipts/receivable${buildQuery(params)}`',
      '`/administration/goods-receipts/of-order/${id}`',
      '`/administration/goods-receipts/returnable-lines${buildQuery({ goodsReceiptId })}`',
      'get<AdministrationGoodsReceiptDetailDto>(`/administration/goods-receipts/${id}`)',
    ]) {
      expect(RECEIPT_CLIENT, call).toContain(call);
    }
    // Every write answers 204 to who may write and not read, those of the files and of the signed copy
    // among them.
    const controller = read('warehouses/goods-receipts/goods-receipt.controller.ts');
    expect(controller).toMatch(/service\.readable\([^;]+\) === null\) \{\s*noContent\(res\);/u);
    // The create, the posting and the cancel.
    expect(
      RECEIPT_CLIENT.match(/\bpost<AdministrationGoodsReceiptDetailDto \| undefined>\(/gu),
    ).toHaveLength(3);
    expect(RECEIPT_CLIENT).toMatch(
      /post<AdministrationGoodsReceiptDetailDto \| undefined>\(\s*'\/administration\/goods-receipts',\s*body,?\s*\)/u,
    );
    expect(RECEIPT_CLIENT).toMatch(
      /patch<AdministrationGoodsReceiptDetailDto \| undefined>\(\s*`\/administration\/goods-receipts\/\$\{id\}`,\s*body,?\s*\)/u,
    );
    for (const act of ['post', 'cancel']) {
      expect(RECEIPT_CLIENT, act).toMatch(
        new RegExp(
          `post<AdministrationGoodsReceiptDetailDto \\| undefined>\\(\\s*\`/administration/goods-receipts/\\$\\{id\\}/${act}\`,\\s*body,?\\s*\\)`,
          'u',
        ),
      );
    }
    // The print sends nothing, its body being strict and empty, and always answers its paper.
    expect(RECEIPT_CLIENT).toContain(
      'post<AdministrationGoodsReceiptPaperDto>(`/administration/goods-receipts/${id}/print`, {})',
    );
    // The export is saved under the name the server gives it, which a download does not read.
    const name = 'goods-receipts-${cairoYmd(new Date())}.csv';
    expect(RECEIPT_CLIENT).toContain(name);
    expect(read('warehouses/goods-receipts/goods-receipt-export.ts')).toContain(name);
  });

  it('a receipt’s papers: a file beside what it is and its draft’s version, its bytes, and its DELETE (P5.W3a)', () => {
    const adding = RECEIPT_CLIENT.slice(
      RECEIPT_CLIENT.indexOf('export const addGoodsReceiptAttachment'),
      RECEIPT_CLIENT.indexOf('export const removeGoodsReceiptAttachment'),
    );
    // The route's fields are strict: the file, what it is and the version, and nothing else.
    expect([...adding.matchAll(/form\.append\('([^']+)'/gu)].map((m) => m[1])).toEqual([
      'file',
      'label',
      'version',
    ]);
    expect(adding).toMatch(
      /upload<AdministrationGoodsReceiptDetailDto \| undefined>\(\s*`\/administration\/goods-receipts\/\$\{id\}\/attachments`/u,
    );
    expect(RECEIPT_CLIENT).toContain(
      'fetchBlob(`/administration/goods-receipts/${id}/attachments/${attachmentId}`)',
    );
    // This one and the signed copy's.
    expect(RECEIPT_CLIENT.match(/\bdel</gu)).toHaveLength(2);
    expect(RECEIPT_CLIENT).toMatch(
      /del<AdministrationGoodsReceiptDetailDto \| undefined>\(\s*`\/administration\/goods-receipts\/\$\{id\}\/attachments\/\$\{attachmentId\}\$\{buildQuery\(\{ version \}\)\}`/u,
    );
  });

  it('the supplier returns: list, one, a draft written and edited, its posting and its cancel, its files, its paper and the paper’s signed copy (P5.W4, P5.W6a)', () => {
    const served = declared(read('warehouses/supplier-returns/supplier-return.routes.ts'));
    for (const route of [
      'get /',
      'get /:id',
      'post /',
      'patch /:id',
      'post /:id/post',
      'post /:id/cancel',
      'post /:id/print',
      'post /:id/attachments',
      'get /:id/attachments/:attachmentId',
      'delete /:id/attachments/:attachmentId',
      'get /:id/signed-copy',
      'post /:id/signed-copy',
      'delete /:id/signed-copy',
    ]) {
      expect(served.has(route), route).toBe(true);
    }
    for (const call of [
      '`/administration/supplier-returns${buildQuery(params)}`',
      'get<AdministrationSupplierReturnDetailDto>(`/administration/supplier-returns/${id}`)',
    ]) {
      expect(RETURN_CLIENT, call).toContain(call);
    }
    // Every write answers 204 to who may write and not read, those of the files and of the signed copy
    // among them.
    const controller = read('warehouses/supplier-returns/supplier-return.controller.ts');
    expect(controller).toMatch(/service\.readable\([^;]+\) === null\) \{\s*noContent\(res\);/u);
    // The create, the posting and the cancel.
    expect(
      RETURN_CLIENT.match(/\bpost<AdministrationSupplierReturnDetailDto \| undefined>\(/gu),
    ).toHaveLength(3);
    expect(RETURN_CLIENT).toMatch(
      /post<AdministrationSupplierReturnDetailDto \| undefined>\(\s*'\/administration\/supplier-returns',\s*body,?\s*\)/u,
    );
    expect(RETURN_CLIENT).toMatch(
      /patch<AdministrationSupplierReturnDetailDto \| undefined>\(\s*`\/administration\/supplier-returns\/\$\{id\}`,\s*body,?\s*\)/u,
    );
    for (const act of ['post', 'cancel']) {
      expect(RETURN_CLIENT, act).toMatch(
        new RegExp(
          `post<AdministrationSupplierReturnDetailDto \\| undefined>\\(\\s*\`/administration/supplier-returns/\\$\\{id\\}/${act}\`,\\s*body,?\\s*\\)`,
          'u',
        ),
      );
    }
    // The print sends nothing, its body being strict and empty, and always answers its paper.
    expect(RETURN_CLIENT).toContain(
      'post<AdministrationSupplierReturnPaperDto>(`/administration/supplier-returns/${id}/print`, {})',
    );
  });

  it('what shows why goods go back: a file beside what it is and its draft’s version, its bytes, and its DELETE (P5.W4a)', () => {
    const adding = RETURN_CLIENT.slice(
      RETURN_CLIENT.indexOf('export const addSupplierReturnAttachment'),
      RETURN_CLIENT.indexOf('export const removeSupplierReturnAttachment'),
    );
    // The route's fields are strict: the file, what it is and the version, and nothing else.
    expect([...adding.matchAll(/form\.append\('([^']+)'/gu)].map((m) => m[1])).toEqual([
      'file',
      'label',
      'version',
    ]);
    expect(adding).toMatch(
      /upload<AdministrationSupplierReturnDetailDto \| undefined>\(\s*`\/administration\/supplier-returns\/\$\{id\}\/attachments`/u,
    );
    expect(RETURN_CLIENT).toContain(
      'fetchBlob(`/administration/supplier-returns/${id}/attachments/${attachmentId}`)',
    );
    // This one and the signed copy's.
    expect(RETURN_CLIENT.match(/\bdel</gu)).toHaveLength(2);
    expect(RETURN_CLIENT).toMatch(
      /del<AdministrationSupplierReturnDetailDto \| undefined>\(\s*`\/administration\/supplier-returns\/\$\{id\}\/attachments\/\$\{attachmentId\}\$\{buildQuery\(\{ version \}\)\}`/u,
    );
  });

  it.each([
    ['a goods receipt', 'GoodsReceipt', 'goods-receipts', RECEIPT_CLIENT],
    ['a supplier return', 'SupplierReturn', 'supplier-returns', RETURN_CLIENT],
    ['a stock adjustment', 'StockAdjustment', 'stock-adjustments', ADJUSTMENT_CLIENT],
  ])(
    'the signed copy of %s: filed beside its version alone, its bytes, and taken off by its version (P5.W6a)',
    (_of, name, slug, source) => {
      const filing = source.slice(
        source.indexOf(`export const file${name}SignedCopy`),
        source.indexOf(`export const remove${name}SignedCopy`),
      );
      // The route's fields are strict: the file and the version, and nothing else.
      expect([...filing.matchAll(/form\.append\('([^']+)'/gu)].map((m) => m[1])).toEqual([
        'file',
        'version',
      ]);
      const route = `/administration/${slug}/\${id}/signed-copy`;
      const flat = source.replace(/\s+/gu, '');
      const answers = `<Administration${name}DetailDto|undefined>`;
      expect(flat).toContain(`upload${answers}(\`${route}\`,form,)`);
      expect(flat).toContain(`fetchBlob(\`${route}\`)`);
      expect(flat).toContain(`del${answers}(\`${route}\${buildQuery({version})}\`,)`);
    },
  );

  it('the material requests: list, what awaits a decision, one, the stores one may ask, a draft written and edited, each act and a draft’s files (P6.W1a, P6.W1b, P6.W2, P6.W5a)', () => {
    const routes = read('warehouses/material-requests/material-request.routes.ts');
    const served = declared(routes);
    for (const route of [
      'get /',
      'get /awaiting-decision',
      'get /warehouses',
      'get /:id',
      'post /',
      'patch /:id',
      'post /:id/submit',
      'post /:id/decide',
      'post /:id/return',
      'post /:id/cancel',
      'post /:id/cancel-remainder',
      'post /:id/attachments',
      'get /:id/attachments/:attachmentId',
      'delete /:id/attachments/:attachmentId',
    ]) {
      expect(served.has(route), route).toBe(true);
    }
    // A literal registered after '/:id' would be read as a request's id — and 400.
    const registered = (path: string): number =>
      routes.search(new RegExp(`router\\.get\\(\\s*'${path}'`, 'u'));
    for (const literal of ['/awaiting-decision', '/warehouses']) {
      expect(registered(literal), literal).toBeGreaterThan(-1);
      expect(registered(literal), literal).toBeLessThan(registered('/:id'));
    }
    for (const call of [
      '`/administration/material-requests${buildQuery(params)}`',
      '`/administration/material-requests/awaiting-decision${buildQuery(params)}`',
      'get<AdministrationMaterialRequestDetailDto>(`/administration/material-requests/${id}`)',
      // The branch's own, or of a draft, which the one field of its strict query names.
      '`/administration/material-requests/warehouses${buildQuery({ materialRequestId })}`',
      '`/administration/material-requests/${id}/${name}`',
      'fetchBlob(`/administration/material-requests/${id}/attachments/${attachmentId}`)',
    ]) {
      expect(MATERIAL_CLIENT, call).toContain(call);
    }
    // The route's fields are strict: the file, what it is and the version, and nothing else.
    expect([...MATERIAL_CLIENT.matchAll(/form\.append\('([^']+)'/gu)].map((m) => m[1])).toEqual([
      'file',
      'label',
      'version',
    ]);
    // Every write answers 204 to who may write and not read.
    expect(read('warehouses/material-requests/material-request.controller.ts')).toMatch(
      /service\.readable\([^;]+\) === null\) \{\s*noContent\(res\);/u,
    );
    expect(MATERIAL_CLIENT).toMatch(
      /upload<AdministrationMaterialRequestDetailDto \| undefined>\(\s*`\/administration\/material-requests\/\$\{id\}\/attachments`/u,
    );
    expect(MATERIAL_CLIENT.match(/\bdel</gu)).toHaveLength(1);
    expect(MATERIAL_CLIENT).toMatch(
      /del<AdministrationMaterialRequestDetailDto \| undefined>\(\s*`\/administration\/material-requests\/\$\{id\}\/attachments\/\$\{attachmentId\}\$\{buildQuery\(\{ version \}\)\}`/u,
    );
    for (const name of ['submit', 'decide', 'return', 'cancel', 'cancel-remainder']) {
      expect(MATERIAL_CLIENT, name).toContain(`=> act(id, '${name}', body);`);
    }
    // The create, and the acts' one call; the edit is the one PATCH.
    expect(
      MATERIAL_CLIENT.match(/\bpost<AdministrationMaterialRequestDetailDto \| undefined>\(/gu),
    ).toHaveLength(2);
    expect(MATERIAL_CLIENT).toMatch(
      /post<AdministrationMaterialRequestDetailDto \| undefined>\(\s*'\/administration\/material-requests',\s*body,?\s*\)/u,
    );
    expect(MATERIAL_CLIENT.match(/\bpatch</gu)).toHaveLength(1);
    expect(MATERIAL_CLIENT).toMatch(
      /patch<AdministrationMaterialRequestDetailDto \| undefined>\(\s*`\/administration\/material-requests\/\$\{id\}`,\s*body,?\s*\)/u,
    );
  });

  it('the stock issues: list, one, those of a request, what is left of it, a draft’s create, edit, posting and cancel, and what may still come back of one (P6.W3a to P6.W5a)', () => {
    const routes = read('warehouses/stock-issues/stock-issue.routes.ts');
    const served = declared(routes);
    for (const route of [
      'get /',
      'get /:id',
      'get /of-request/:id',
      'get /issuable-lines',
      'get /returnable-lines',
      'post /',
      'patch /:id',
      'post /:id/post',
      'post /:id/cancel',
    ]) {
      expect(served.has(route), route).toBe(true);
    }
    // A literal registered after '/:id' would be read as an issue's id — and 400.
    const registered = (path: string): number =>
      routes.search(new RegExp(`router\\.get\\(\\s*'${path}'`, 'u'));
    for (const literal of ['/issuable-lines', '/returnable-lines']) {
      expect(registered(literal), literal).toBeGreaterThan(-1);
      expect(registered(literal), literal).toBeLessThan(registered('/:id'));
    }
    for (const call of [
      '`/administration/stock-issues${buildQuery(params)}`',
      'get<AdministrationStockIssueDetailDto>(`/administration/stock-issues/${id}`)',
      'get<AdministrationRequestStockIssueDto[]>(`/administration/stock-issues/of-request/${id}`)',
      '`/administration/stock-issues/issuable-lines${buildQuery({ materialRequestId })}`',
      '`/administration/stock-issues/returnable-lines${buildQuery({ stockIssueId })}`',
      "post<AdministrationStockIssueDetailDto | undefined>('/administration/stock-issues', body)",
    ]) {
      expect(ISSUE_CLIENT, call).toContain(call);
    }
    // Every write answers 204 to who may write and not read.
    expect(read('warehouses/stock-issues/stock-issue.controller.ts')).toMatch(
      /service\.readable\([^;]+\) === null\) \{\s*noContent\(res\);/u,
    );
    expect(
      ISSUE_CLIENT.match(/\b(?:post|patch)<AdministrationStockIssueDetailDto \| undefined>\(/gu),
    ).toHaveLength(4);
    for (const act of ['post', 'cancel']) {
      expect(ISSUE_CLIENT, act).toMatch(
        new RegExp(
          `post<AdministrationStockIssueDetailDto \\| undefined>\\(\\s*\`/administration/stock-issues/\\$\\{id\\}/${act}\`,\\s*body,?\\s*\\)`,
          'u',
        ),
      );
    }
    expect(ISSUE_CLIENT).toMatch(
      /patch<AdministrationStockIssueDetailDto \| undefined>\(\s*`\/administration\/stock-issues\/\$\{id\}`,\s*body,?\s*\)/u,
    );
    expect(ISSUE_CLIENT).not.toMatch(/\bdel</u);
  });

  it('the stock returns: list, one, a draft’s create, edit, posting and cancel, and its files (P6.W4a, P6.W4b)', () => {
    const served = declared(read('warehouses/stock-returns/stock-return.routes.ts'));
    for (const route of [
      'get /',
      'get /:id',
      'post /',
      'patch /:id',
      'post /:id/post',
      'post /:id/cancel',
      'post /:id/attachments',
      'get /:id/attachments/:attachmentId',
      'delete /:id/attachments/:attachmentId',
    ]) {
      expect(served.has(route), route).toBe(true);
    }
    for (const call of [
      '`/administration/stock-returns${buildQuery(params)}`',
      'get<AdministrationStockReturnDetailDto>(`/administration/stock-returns/${id}`)',
      "post<AdministrationStockReturnDetailDto | undefined>('/administration/stock-returns', body)",
      'fetchBlob(`/administration/stock-returns/${id}/attachments/${attachmentId}`)',
    ]) {
      expect(TAKEN_BACK_CLIENT, call).toContain(call);
    }
    // Every write answers 204 to who may write and not read, those of the files among them.
    expect(read('warehouses/stock-returns/stock-return.controller.ts')).toMatch(
      /service\.readable\([^;]+\) === null\) \{\s*noContent\(res\);/u,
    );
    for (const act of ['post', 'cancel']) {
      expect(TAKEN_BACK_CLIENT, act).toMatch(
        new RegExp(
          `post<AdministrationStockReturnDetailDto \\| undefined>\\(\\s*\`/administration/stock-returns/\\$\\{id\\}/${act}\`,\\s*body,?\\s*\\)`,
          'u',
        ),
      );
    }
    expect(TAKEN_BACK_CLIENT.match(/\bpost</gu)).toHaveLength(3);
    expect(TAKEN_BACK_CLIENT.match(/\bpatch</gu)).toHaveLength(1);
    expect(TAKEN_BACK_CLIENT).toMatch(
      /patch<AdministrationStockReturnDetailDto \| undefined>\(\s*`\/administration\/stock-returns\/\$\{id\}`,\s*body,?\s*\)/u,
    );
    // The route's fields are strict: the file, what it is and the version, and nothing else.
    expect([...TAKEN_BACK_CLIENT.matchAll(/form\.append\('([^']+)'/gu)].map((m) => m[1])).toEqual([
      'file',
      'label',
      'version',
    ]);
    expect(TAKEN_BACK_CLIENT).toMatch(
      /upload<AdministrationStockReturnDetailDto \| undefined>\(\s*`\/administration\/stock-returns\/\$\{id\}\/attachments`/u,
    );
    expect(TAKEN_BACK_CLIENT.match(/\bdel</gu)).toHaveLength(1);
    expect(TAKEN_BACK_CLIENT).toMatch(
      /del<AdministrationStockReturnDetailDto \| undefined>\(\s*`\/administration\/stock-returns\/\$\{id\}\/attachments\/\$\{attachmentId\}\$\{buildQuery\(\{ version \}\)\}`/u,
    );
  });

  it('calls no endpoint the API does not declare — no record deleted anywhere', () => {
    // Elsewhere each `del<` takes a file's link off its record: an attachment's, or the signed copy's
    // (pinned above).
    for (const source of [
      CATALOG_CLIENT,
      WAREHOUSE_CLIENT,
      PEOPLE_CLIENT,
      POLICY_CLIENT,
      STOCK_CLIENT,
      REPORTS_CLIENT,
    ]) {
      expect(source).not.toMatch(/\bdel</u);
    }
  });
});

describe('every gate a screen copies from the API is the one the API holds', () => {
  it('the register’s category filter: exactly the keys the categories’ read admits', () => {
    const route = read('catalog/item-categories/item-category.routes.ts');
    const any =
      /router\.get\(\s*'\/',\s*authenticate,\s*authorizeAny\(([^)]*)\)/u.exec(route)?.[1] ?? '';
    const keys = [...any.matchAll(/'([^']+)'/gu)].map((m) => m[1] as string);
    expect(keys.length).toBeGreaterThan(0);
    expect(new Set(CATEGORY_READ_KEYS)).toEqual(new Set(keys));
  });

  it('the item picker: exactly the keys the item reads admit, list and one (P2 plan §4.1)', () => {
    const route = read('catalog/items/item.routes.ts');
    const keys = [
      ...(/const ITEM_READ_KEYS = \[([^\]]*)\]/u.exec(route)?.[1]?.matchAll(/'([^']+)'/gu) ?? []),
    ].map((m) => m[1] as string);
    expect(keys.length).toBeGreaterThan(0);
    expect(new Set(ITEM_PICKER_GRANTS)).toEqual(new Set(keys));
    // Both reads take that gate: the search and the resolve-by-id.
    expect(route.match(/authorizeAny\(\.\.\.ITEM_READ_KEYS\)/gu)).toHaveLength(2);
  });

  it('the supplier picker: the one key the supplier list takes (P3 plan §9.4)', () => {
    const route = read('procurement/suppliers/supplier.routes.ts');
    expect(/router\.get\(\s*'\/',\s*authenticate,\s*authorize\('([^']+)'\)/u.exec(route)?.[1]).toBe(
      SUPPLIER_PICKER_GRANT,
    );
  });

  it('the warehouse picker: the one key the warehouse list takes (P4 plan §9.4)', () => {
    const route = read('warehouses/warehouses/warehouse.routes.ts');
    expect(/router\.get\(\s*'\/',\s*authenticate,\s*authorize\('([^']+)'\)/u.exec(route)?.[1]).toBe(
      WAREHOUSE_PICKER_GRANT,
    );
  });

  it('the stores of a stock document: the key that writes it, on the route and in the service (P5.W1c)', () => {
    const route = read('warehouses/warehouses/warehouse.routes.ts');
    const gate =
      /router\.get\(\s*'\/writable',\s*authenticate,\s*(authorize(?:Any)?)\(([^)]*)\)/u.exec(route);
    const grants = ADMINISTRATION_WRITABLE_WAREHOUSE_DOCUMENTS.map(
      (of) => WRITABLE_WAREHOUSE_GRANTS[of],
    );
    expect([...(gate?.[2] ?? '').matchAll(/'([^']+)'/gu)].map((m) => m[1])).toEqual(grants);
    // The service then asks for the key of the document it was asked about.
    const service = read('warehouses/warehouses/warehouse.service.ts');
    const keys = /const WRITE_KEYS[^=]*= \{([^}]*)\}/u.exec(service)?.[1] ?? '';
    expect([...keys.matchAll(/(\w+): '([^']+)'/gu)].map(([, of, key]) => [of, key])).toEqual(
      Object.entries(WRITABLE_WAREHOUSE_GRANTS),
    );
  });
});

describe('every sort a screen offers is one the API sorts on', () => {
  const page = (name: string): string => readFileSync(resolve(HERE, 'pages', name), 'utf8');

  it('items: the code and the Arabic name', () => {
    const fields = sortable(read('catalog/items/item.service.ts'));
    expect(fields).toEqual(expect.arrayContaining(['code', 'name.ar']));
    expect(page('ItemsPage.tsx')).toContain("sortKey: 'name.ar'");
  });

  it('warehouses: the code and the Arabic name', () => {
    expect(sortable(read('warehouses/warehouses/warehouse.service.ts'))).toEqual(
      expect.arrayContaining(['code', 'name.ar']),
    );
    expect(page('WarehousesPage.tsx')).toContain("sortKey: 'name.ar'");
  });

  it('suppliers: the code and the Arabic name', () => {
    expect(sortable(read('procurement/suppliers/supplier.service.ts'))).toEqual(
      expect.arrayContaining(['code', 'name.ar']),
    );
    expect(page('SuppliersPage.tsx')).toContain("sortKey: 'name.ar'");
  });

  it('purchase requests: the register sorts only on the contract’s four columns, the service’s own', () => {
    expect(read('procurement/purchase-requests/purchase-request.service.ts')).toContain(
      'sortableFields: ADMINISTRATION_PURCHASE_REQUEST_SORTS,',
    );
    const register = page('PurchaseRequestsPage.tsx');
    const sortable = [
      ...register.matchAll(/key: '([a-zA-Z]+)',\s*header: [^\n]+\n\s*sortable: true/gu),
    ].map((m) => m[1] as string);
    expect(sortable.sort()).toEqual([...ADMINISTRATION_PURCHASE_REQUEST_SORTS].sort());
  });

  it('units and categories: the sort order and the Arabic name — and the selects’ whole read too', () => {
    for (const service of [
      'catalog/catalog-items/catalog-item.service.ts',
      'catalog/item-categories/item-category.service.ts',
    ]) {
      expect(sortable(read(service)), service).toEqual(
        expect.arrayContaining(['sortOrder', 'name.ar']),
      );
    }
    const catalogs = page('CatalogsPage.tsx');
    expect(catalogs).toContain("key: 'sortOrder',");
    expect(catalogs).toContain("key: 'name.ar',");
    expect(CATALOG_CLIENT).toContain("sortBy: 'sortOrder'");
  });
});
