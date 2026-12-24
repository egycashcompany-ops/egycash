// The UI → API seam, checked against the API's own source, as `administration-api-contract.spec.ts`
// does: a path or verb the API does not serve, or a sort it ignores, typechecks and renders, and fails
// only when a reader clicks.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const API = resolve(HERE, '../../../../api/src/modules/marketing');
const read = (path: string): string => readFileSync(resolve(API, path), 'utf8');
const own = (path: string): string => readFileSync(resolve(HERE, path), 'utf8');

const MANIFEST = read('marketing.module.ts');
const CLIENT_ROUTES = read('clients/client.routes.ts');
const AREA_ROUTES = read('branch-areas/branch-area.routes.ts');
const PRICE_ROUTES = read('price-tables/price-table.routes.ts');

/** The verb + path pairs a router declares, e.g. `get /:id`. */
const declared = (routes: string): string[] =>
  [...routes.matchAll(/router\.(get|post|patch|put|delete)\(\s*'([^']+)'/gu)].map(
    ([, verb, path]) => `${verb ?? ''} ${path ?? ''}`,
  );

/** The fields a page's columns sort on. */
const sorts = (page: string): string[] =>
  [...own(page).matchAll(/\{\s*key: '([^']+)',(?:(?!render:)[\s\S])*?sortable: true/gu)].map(
    (m) => /sortKey: '([^']+)'/u.exec(m[0])?.[1] ?? (m[1] as string),
  );

const sortable = (service: string): string[] =>
  [...(/sortableFields: \[([^\]]*)\]/u.exec(read(service))?.[1] ?? '').matchAll(/'([^']+)'/gu)].map(
    (m) => m[1] as string,
  );

describe('every endpoint the module’s client calls exists on the API', () => {
  it('mounts the nine routers it targets', () => {
    for (const prefix of [
      'clients',
      'client-sources',
      'contracts',
      'annexes',
      'price-tables',
      'services',
      'areas',
      'paper-kinds',
      'branch-areas',
    ]) {
      expect(MANIFEST, prefix).toContain(`prefix: '/marketing/${prefix}'`);
    }
  });

  it('clients: read, add, edit, papers and links — no client is ever deleted', () => {
    expect(declared(CLIENT_ROUTES)).toEqual([
      'get /',
      'post /',
      'get /:id',
      'patch /:id',
      'post /:id/papers',
      'get /:id/papers/:paperId',
      'delete /:id/papers/:paperId',
      'post /:id/links',
      'delete /:id/links/:source/:sourceId',
      'get /unlinked',
    ]);
    const calls = own('api/clients-api.ts');
    for (const path of [
      '`/marketing/clients${buildQuery(params)}`',
      "post<MarketingClientDetailDto>('/marketing/clients', body)",
      'get<MarketingClientDetailDto>(`/marketing/clients/${id}`)',
      'patch<MarketingClientDetailDto>(`/marketing/clients/${id}`, body)',
      'upload<MarketingClientDetailDto>(`/marketing/clients/${id}/papers`, form)',
      'fetchBlob(`/marketing/clients/${id}/papers/${paperId}`)',
      '`/marketing/clients/${id}/papers/${paperId}${buildQuery({ version })}`',
      'post<MarketingClientDetailDto>(`/marketing/clients/${id}/links`, body)',
      '`/marketing/clients/${id}/links/${source}/${sourceId}${buildQuery({ version })}`',
      "'/marketing/client-sources/unlinked'",
    ]) {
      expect(calls, path).toContain(path);
    }
  });

  it('contracts and annexes: their own calls, and the ones the two share', () => {
    expect(declared(read('contracts/contract.routes.ts'))).toEqual([
      'get /',
      'get /export',
      'post /',
      'post /:id/annexes',
      'post /:id/termination',
    ]);
    expect(declared(read('shared/agreement.routes.ts'))).toEqual([
      'get /:id',
      'patch /:id',
      'delete /:id',
      'post /:id/papers',
      'get /:id/papers/:paperId',
      'delete /:id/papers/:paperId',
      'post /:id/submission',
      'delete /:id/submission',
      'post /:id/approval-decisions',
      'post /:id/reopening',
      'post /:id/signing',
      'post /:id/registration',
    ]);
    const calls = own('api/agreements-api.ts');
    for (const call of [
      "contract: '/marketing/contracts',",
      "annex: '/marketing/annexes',",
      '`/marketing/contracts${buildQuery(params)}`',
      '`/marketing/contracts/export${buildQuery({ ...params, locale })}`',
      "post<MarketingContractDetailDto>('/marketing/contracts', body)",
      'post<MarketingAnnexDetailDto>(`/marketing/contracts/${contractId}/annexes`, body)',
      'post<MarketingContractDetailDto>(`/marketing/contracts/${id}/termination`, body)',
      'patch<MarketingContractDetailDto>(`/marketing/contracts/${id}`, body)',
      'patch<MarketingAnnexDetailDto>(`/marketing/annexes/${id}`, body)',
      'get<AgreementDetails[K]>(`${BASES[kind]}/${id}`)',
      'del<void>(`${pathOf(of)}${buildQuery({ version: of.version })}`)',
      'post<AgreementDetails[K]>(`${pathOf(of)}/submission`',
      'del<AgreementDetails[K]>(`${pathOf(of)}/submission${buildQuery({ version: of.version })}`)',
      'post<AgreementDetails[K]>(`${pathOf(of)}/approval-decisions`',
      'post<AgreementDetails[K]>(`${pathOf(of)}/reopening`',
      "how: 'signing' | 'registration'",
      'upload<AgreementDetails[K]>(`${pathOf(of)}/${how}`, form)',
      'upload<AgreementDetails[K]>(`${pathOf(of)}/papers`, form)',
      'fetchBlob(`${pathOf(of)}/papers/${paperId}`)',
      '`${pathOf(of)}/papers/${paperId}${buildQuery({ version: of.version })}`',
    ]) {
      expect(calls, call).toContain(call);
    }
  });

  it('price tables: read, saved whole, copied again', () => {
    expect(declared(PRICE_ROUTES).slice(0, 3)).toEqual(['get /:id', 'put /:id', 'post /:id/base']);
    const calls = own('api/price-tables-api.ts');
    for (const call of [
      'get<MarketingPriceTableDto>(`/marketing/price-tables/${id}`)',
      'put<MarketingPriceTableDto>(`/marketing/price-tables/${id}`, body)',
      'post<MarketingPriceTableDto>(`/marketing/price-tables/${id}/base`, body)',
    ]) {
      expect(calls, call).toContain(call);
    }
  });

  it('the three lists: read, add, edit — a row is retired, never deleted', () => {
    expect(declared(read('lists/list-row.routes.ts'))).toEqual(['get /', 'post /', 'patch /:id']);
    const calls = own('api/lists-api.ts');
    for (const path of ['services', 'areas', 'paper-kinds']) {
      expect(calls, path).toContain(`'/marketing/${path}'`);
    }
  });

  it('branches’ areas: the banks, a bank’s branches, and one save', () => {
    expect(declared(AREA_ROUTES)).toEqual([
      'get /banks',
      'get /banks/:bankId',
      'patch /banks/:bankId',
    ]);
    const calls = own('api/branch-areas-api.ts');
    expect(calls).toContain("'/marketing/branch-areas/banks'");
    expect(calls).toContain('`/marketing/branch-areas/banks/${bankId}${buildQuery(params)}`');
    expect(calls).toMatch(
      /patch<[^>]+>\(`\/marketing\/branch-areas\/banks\/\$\{bankId\}`, body\)/u,
    );
  });
});

describe('the headers a reader sorts by', () => {
  it('are fields the API sorts on', () => {
    const clients = sorts('pages/ClientsPage.tsx');
    expect(clients).toEqual(['code', 'name.ar']);
    expect(sortable('clients/client.service.ts')).toEqual(expect.arrayContaining(clients));
    const contracts = sorts('pages/ContractsPage.tsx');
    expect(contracts).toEqual(['code', 'title', 'startsOn', 'termEndsOn']);
    const keys = /SORT_KEYS: readonly SortKey\[\] = \[([^\]]*)\]/u.exec(
      read('contracts/contract.service.ts'),
    )?.[1];
    for (const key of contracts) expect(keys, key).toContain(`'${key}'`);
    const lists = sorts('pages/SetupPage.tsx');
    expect(lists).toEqual(['sortOrder', 'name.ar']);
    expect(sortable('lists/list-row.service.ts')).toEqual(expect.arrayContaining(lists));
    // The branches are sorted by the page's own two; the API reads the rest as the name.
    expect(sorts('pages/BranchAreasPage.tsx')).toEqual(['code', 'name']);
  });
});
