// Which branch each list written to a file is asked under (administration-module-phase-3.md §1.4 item
// 7): the command bar's, and none when none is chosen. `api-client.spec.ts` holds that of
// `downloadExport` itself; this one holds that every list export's own function goes through it, by
// calling that function. The files that go under no branch are not here: one employee's days are in
// `attendance-export-branch.spec.ts`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportGoodsReceipts } from '../../modules/administration/api/goods-receipts-api';
import { exportPurchaseOrders } from '../../modules/administration/api/purchase-orders-api';
import { exportItemCard, exportWarehouseCard } from '../../modules/administration/api/reports-api';
import {
  exportStockBalances,
  exportStockMovements,
} from '../../modules/administration/api/stock-api';
import { exportRegisterEntries } from '../../modules/atm/api/register-api';
import {
  downloadAttendanceExport,
  downloadDecisionsExport,
} from '../../modules/hr/attendance/api/attendance-api';
import { exportApplicantsCsv } from '../../modules/hr/recruitment/applicants/api/applicant-api';
import { downloadAuditExport } from '../../modules/system-admin/audit/api/audit-api';
import { setActiveBranch } from './api-client';

const days = { from: '2026-12-01', to: '2026-12-21' };

const LIST_EXPORTS = [
  ['/hr/attendance/export', () => downloadAttendanceExport(days, 'days.csv')],
  ['/hr/attendance/decisions/export', () => downloadDecisionsExport(days)],
  ['/hr/applicants/export', () => exportApplicantsCsv({})],
  ['/atm/register/entries/export', () => exportRegisterEntries({})],
  ['/platform/audit-logs/export', () => downloadAuditExport({ page: 1, pageSize: 25 })],
  ['/administration/purchase-orders/export', () => exportPurchaseOrders({})],
  ['/administration/stock-balances/export', () => exportStockBalances({})],
  ['/administration/stock-movements/export', () => exportStockMovements(days)],
  ['/administration/goods-receipts/export', () => exportGoodsReceipts({})],
  ['/administration/reports/item-card/export', () => exportItemCard({ itemId: 'i-1', ...days })],
  [
    '/administration/reports/warehouse-card/export',
    () => exportWarehouseCard({ warehouseId: 'w-1', ...days }),
  ],
] as const;

describe('a list written to a file goes under the command bar’s branch', () => {
  /** Each request made: its path without the API's own prefix, and the branch it named. */
  let seen: [path: string, branch: string | null][];

  beforeEach(() => {
    seen = [];
    vi.stubGlobal('document', {
      createElement: () => ({ click: () => undefined, remove: () => undefined }),
      body: { appendChild: () => undefined },
    });
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const { pathname } = new URL(String(input), 'http://ecms.local');
      seen.push([
        pathname.replace(/^.*\/api\/v1/, ''),
        new Headers(init?.headers).get('X-Active-Branch'),
      ]);
      return new Response('x', { status: 200 });
    });
  });

  afterEach(() => {
    setActiveBranch(null);
    vi.unstubAllGlobals();
  });

  it.each(LIST_EXPORTS)('%s, and under none when none is chosen', async (path, download) => {
    await download();
    setActiveBranch('branch-1');
    await download();
    expect(seen).toEqual([
      [path, null],
      [path, 'branch-1'],
    ]);
  });
});
