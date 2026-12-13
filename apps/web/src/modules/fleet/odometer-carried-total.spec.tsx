// The total under an alarm filter rides with the list ONCE per view, not on every page (review of
// «منع تكرار الطلب في الصفحة», 2026-12-13).
//
// The server computes the total over the filter (`summaryOf`, every matching row) only when the list
// request asks for it (`withSummary`). The screen's list query asks while it holds no usable total
// for the filters — none yet, one a write invalidated, one older than the projection's 30 s — and
// fills the total's own key with the answer, so the next page of the same view finds it there and
// asks nothing. Nothing else that lists the log asks: the Excel walk calls the API directly, and the
// other screens pass no filters to carry. The server side of the flag is counted in
// `apps/api/tests/integration/fleet-odometer-page-requests.spec.ts`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type FleetOdometerSummaryDto } from '@ecms/contracts';
import { useOdometerLogs, type OdometerLogsAnswer } from './api/fleet-queries';
import { odometerSummaryKey, type OdometerSummaryParams } from './api/odometer-summary-queries';
import { asksForTotal, CARRIED_TOTAL_FRESH_MS } from './lib/odometer-requests';
import * as api from './api/fleet-api';

vi.mock('./api/fleet-api', async (importOriginal) => ({
  ...(await importOriginal<typeof api>()),
  listOdometerLogs: vi.fn(),
}));

const listOdometerLogs = vi.mocked(api.listOdometerLogs);

const FILTERS: OdometerSummaryParams = { from: '2026-11-01', to: '2026-11-30', alerts: ['red'] };
const TOTAL: FleetOdometerSummaryDto = { km: 1234, validRows: 10, invalidRows: 1, openRows: 2 };

const pageOf = (page: number, summary?: FleetOdometerSummaryDto): api.FleetOdometerLogPage => ({
  items: [],
  meta: { page, pageSize: 25, totalItems: 100, totalPages: 4 },
  ...(summary === undefined ? {} : { summary }),
});

/** The list query the hook builds for `params`, asked as the query cache would ask it. */
const fetcherFor = (
  qc: QueryClient,
  params: Record<string, unknown>,
  carry: OdometerSummaryParams | undefined,
): (() => Promise<OdometerLogsAnswer>) => {
  const Probe = (): JSX.Element => {
    // Disabled, so rendering builds the query without sending it; the test sends it.
    useOdometerLogs(params as api.FleetListParams, false, carry);
    return <i />;
  };
  renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <Probe />
    </QueryClientProvider>,
  );
  const query = qc
    .getQueryCache()
    .findAll({ queryKey: ['fleet', 'odometer', 'list', params], exact: true })[0];
  const fn = query?.options.queryFn as
    ((context: unknown) => Promise<OdometerLogsAnswer>) | undefined;
  if (fn === undefined) throw new Error('no list query was built');
  return () => fn({});
};

/** Whether each request the mock received asked for the total. */
const asked = (): boolean[] =>
  listOdometerLogs.mock.calls.map(
    ([params]) => (params as Record<string, unknown>)['withSummary'] === true,
  );

describe('the screen’s list asks for the total once per view', () => {
  let qc: QueryClient;
  beforeEach(() => {
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    listOdometerLogs.mockReset();
    listOdometerLogs.mockImplementation(async (params) => {
      const ask = (params as Record<string, unknown>)['withSummary'] === true;
      return pageOf(Number((params as Record<string, unknown>)['page']), ask ? TOTAL : undefined);
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('a four-page walk: the first page asks and fills the total’s key; the next three ask nothing', async () => {
    const answers: OdometerLogsAnswer[] = [];
    for (const page of [1, 2, 3, 4]) {
      answers.push(await fetcherFor(qc, { ...FILTERS, page, pageSize: 25 }, FILTERS)());
    }
    expect(asked()).toEqual([true, false, false, false]);
    expect(qc.getQueryData(odometerSummaryKey(FILTERS))).toEqual(TOTAL);
    expect(answers.map((answer) => answer.askedTotal)).toEqual([true, false, false, false]);
    expect(answers[0]?.summary).toEqual(TOTAL);
    expect(answers.slice(1).map((answer) => answer.summary)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('a write that invalidates the register makes the next page ask again', async () => {
    await fetcherFor(qc, { ...FILTERS, page: 1, pageSize: 25 }, FILTERS)();
    await qc.invalidateQueries({ queryKey: ['fleet', 'odometer'], refetchType: 'none' });
    await fetcherFor(qc, { ...FILTERS, page: 2, pageSize: 25 }, FILTERS)();
    await fetcherFor(qc, { ...FILTERS, page: 3, pageSize: 25 }, FILTERS)();
    expect(asked()).toEqual([true, true, false]);
  });

  it('a total older than the projection’s window is asked again with the next page', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-13T10:00:00Z'));
    await fetcherFor(qc, { ...FILTERS, page: 1, pageSize: 25 }, FILTERS)();
    vi.setSystemTime(new Date(Date.now() + CARRIED_TOTAL_FRESH_MS - 1_000));
    await fetcherFor(qc, { ...FILTERS, page: 2, pageSize: 25 }, FILTERS)();
    vi.setSystemTime(new Date(Date.now() + 2_000));
    await fetcherFor(qc, { ...FILTERS, page: 3, pageSize: 25 }, FILTERS)();
    expect(asked()).toEqual([true, false, true]);
  });

  it('other filters are another total: asked for again', async () => {
    await fetcherFor(qc, { ...FILTERS, page: 1, pageSize: 25 }, FILTERS)();
    const other = { ...FILTERS, alerts: ['red', 'yellow'] };
    await fetcherFor(qc, { ...other, page: 1, pageSize: 25 }, other)();
    expect(asked()).toEqual([true, true]);
  });

  it('a list with nothing to carry (other screens, a view not filtered by the alarm) never asks', async () => {
    for (const page of [1, 2]) await fetcherFor(qc, { page, pageSize: 25 }, undefined)();
    expect(asked()).toEqual([false, false]);
    expect(qc.getQueryData(odometerSummaryKey(FILTERS))).toBeUndefined();
  });
});

describe('asksForTotal', () => {
  const now = Date.UTC(2026, 11, 13, 10);
  it.each([
    ['nothing held', undefined, true],
    ['a key with no data', { hasData: false, isInvalidated: false, updatedAt: 0 }, true],
    ['a fresh total', { hasData: true, isInvalidated: false, updatedAt: now - 5_000 }, false],
    ['an invalidated total', { hasData: true, isInvalidated: true, updatedAt: now - 5_000 }, true],
    [
      'a total past the window',
      { hasData: true, isInvalidated: false, updatedAt: now - CARRIED_TOTAL_FRESH_MS },
      true,
    ],
  ] as const)('%s', (_label, held, expected) => {
    expect(asksForTotal(held, now)).toBe(expected);
  });
});
