// The gates on HR's three phone check-in screens (D13), read off the routers themselves.
//
// `authorize` is replaced by a stand-in that remembers the key it was built with, so each route's
// real middleware chain says which key guards it — the same key the web route guard, the
// navigation row and the screen's write buttons ask. A route that lost its gate, or gained a
// borrowed key, fails here by name; the HTTP proof (403 without the key) is the integration
// suite's.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Router } from 'express';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../../platform/rbac', () => ({
  authorize: (key: string) =>
    Object.assign((_req: unknown, _res: unknown, next: () => void) => next(), {
      permissionKey: key,
    }),
}));
vi.mock('../../../../platform/auth', () => ({
  authenticate: Object.assign((_req: unknown, _res: unknown, next: () => void) => next(), {
    authenticates: true,
  }),
  authContext: () => {
    throw new Error('not reached');
  },
}));

const { buildAttendanceAreasRouter } = await import('./attendance-area.routes');
const { buildAttendanceMobileDevicesRouter } = await import('./mobile-device.routes');
const { buildAttendancePunchAttemptsRouter } = await import('./punch-attempt.routes');

interface Layer {
  route?: { path: string; methods: Record<string, boolean>; stack: { handle: unknown }[] };
}

/** `METHOD path → [authenticates?, the key authorize was built with]`, for every route. */
const gates = (router: Router): Record<string, [boolean, string | null]> =>
  Object.fromEntries(
    (router.stack as unknown as Layer[]).flatMap((layer) => {
      if (layer.route === undefined) return [];
      const method = Object.keys(layer.route.methods)[0]?.toUpperCase() ?? '?';
      const handles = layer.route.stack.map((s) => s.handle as Record<string, unknown>);
      const key = handles.find((h) => typeof h['permissionKey'] === 'string')?.['permissionKey'];
      return [
        [
          `${method} ${layer.route.path}`,
          [handles.some((h) => h['authenticates'] === true), (key as string | undefined) ?? null],
        ],
      ];
    }),
  );

describe('HR’s phone check-in routes are each behind their own key', () => {
  it('reads the areas on `view` and writes every one of them on `manage`', () => {
    expect(gates(buildAttendanceAreasRouter())).toEqual({
      'GET /': [true, 'attendanceArea.view'],
      'POST /': [true, 'attendanceArea.manage'],
      'PATCH /:id': [true, 'attendanceArea.manage'],
      'DELETE /:id': [true, 'attendanceArea.manage'],
    });
  });

  it('lists the phones on `view` and removes one on `revoke` — no approve, no create', () => {
    expect(gates(buildAttendanceMobileDevicesRouter())).toEqual({
      'GET /': [true, 'attendanceMobileDevice.view'],
      'POST /:id/revoke': [true, 'attendanceMobileDevice.revoke'],
    });
  });

  it('reviews the refused attempts, and their summary by area, on `view` — and nothing else', () => {
    expect(gates(buildAttendancePunchAttemptsRouter())).toEqual({
      'GET /': [true, 'attendanceAttempt.view'],
      'GET /by-area': [true, 'attendanceAttempt.view'],
    });
  });
});

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (file: string): string => readFileSync(resolve(HERE, file), 'utf8');

describe('the screens are mounted, and self-service gains none of their keys', () => {
  const manifest = read('../../hr.module.ts');

  it('mounts the three routers where the web calls them', () => {
    expect(manifest).toContain(
      "{ prefix: '/hr/attendance/areas', router: buildAttendanceAreasRouter() }",
    );
    expect(manifest).toContain(
      "{ prefix: '/hr/attendance/mobile-devices', router: buildAttendanceMobileDevicesRouter() }",
    );
    expect(manifest).toContain(
      "{ prefix: '/hr/attendance/punch-attempts', router: buildAttendancePunchAttemptsRouter() }",
    );
  });

  /**
   * The employee registers their phone and punches through `/mobile/me…`, which needs no key at
   * all. An HR key in the self-service bundle would hand every employee everybody's phones.
   */
  it('grants Employee Self-Service none of them', () => {
    const migration = read('../attendance.migration.ts');
    const essGrants = /ESS_ATTENDANCE_GRANTS = \[([^\]]*)\]/.exec(migration)?.[1] ?? '';
    expect(essGrants).toContain('attendance.view');
    expect(essGrants).not.toMatch(/attendanceArea|attendanceMobileDevice|attendanceAttempt/);
  });
});
