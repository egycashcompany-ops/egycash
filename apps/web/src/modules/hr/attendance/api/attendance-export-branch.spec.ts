// Which attendance files follow the command bar's branch (administration-module-phase-3.md §1.4 item
// 7): the day's list does; one employee's days, whose person the screen already chose, do not.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setActiveBranch } from '../../../../shared/lib/api-client';
import { downloadAttendanceExport, downloadEmployeeAttendance } from './attendance-api';

afterEach(() => {
  setActiveBranch(null);
  vi.unstubAllGlobals();
});

describe('the attendance files under the command bar’s branch', () => {
  it('the list goes under it, and one employee’s days go without it', async () => {
    vi.stubGlobal('document', {
      createElement: () => ({ click: () => undefined, remove: () => undefined }),
      body: { appendChild: () => undefined },
    });
    const seen: [string, string | null][] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'http://ecms.local');
      seen.push([url.search, new Headers(init?.headers).get('X-Active-Branch')]);
      return new Response('x', { status: 200 });
    });
    setActiveBranch('branch-1');
    const days = { from: '2026-12-01', to: '2026-12-21' };

    await downloadAttendanceExport(days, 'days.csv');
    await downloadEmployeeAttendance({ employeeId: 'e1', ...days }, 'e1.csv');

    expect(seen).toEqual([
      ['?from=2026-12-01&to=2026-12-21', 'branch-1'],
      ['?employeeId=e1&from=2026-12-01&to=2026-12-21', null],
    ]);
  });
});
