// Structural invariants for the Attendance surface (AT-6). Each guards a mistake that renders
// perfectly well and is still wrong.
//
// 1. **Every administrative route is permission-gated**, with the same key its server route
//    checks. My Attendance is the deliberate exception — the My Leave precedent: it needs an
//    authenticated employee login rather than a permission, because the endpoints behind it are
//    own-scope BY CONSTRUCTION and cannot be pointed at another employee.
// 2. **Navigation never links to a route that does not exist**, and never advertises a screen the
//    row's own key would not open (the Fleet FW-1 rule).
// 3. **Nothing on these screens can carry money.** Attendance is quantities (§1); pricing is
//    Payroll's. A rate or an amount appearing here would be an architecture breach that no
//    rendering test would ever catch.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { notificationTargetPath } from '@ecms/contracts';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROUTES = readFileSync(resolve(HERE, 'routes.tsx'), 'utf8');
const SEED = readFileSync(resolve(HERE, '../../../../../api/src/seed-navigation.ts'), 'utf8');
const SOURCES = [
  'pages/DailySheetPage.tsx',
  'pages/EmployeeMonthPage.tsx',
  'pages/MyAttendancePage.tsx',
  'pages/RegularizationQueuePage.tsx',
  'components/EmployeePeriodView.tsx',
  'components/RegularizationsTable.tsx',
  'view-model.ts',
  'views/DailySheetView.tsx',
  'views/EmployeeAttendanceView.tsx',
  'views/view-charts.tsx',
  'views/view-parts.tsx',
  'components/OvertimeApprovalDialog.tsx',
  'components/EmployeeAttendanceTab.tsx',
  'mobile/pages/AttendanceAreasPage.tsx',
  'mobile/pages/MobileDevicesPage.tsx',
  'mobile/pages/RefusedAttemptsPage.tsx',
  'mobile/components/MobilePunchCardView.tsx',
  'mobile/components/AttemptDetailDialog.tsx',
  'mobile/components/PhonePosition.tsx',
  'mobile/components/PunchPlaceDialog.tsx',
  'accounts/pages/EmployeeAccountsPage.tsx',
  'fingerprint/pages/FingerprintRegistrationPage.tsx',
  'fingerprint/components/BranchTiles.tsx',
  'fingerprint/components/FingerStep.tsx',
  'fingerprint/components/PersonStep.tsx',
  'fingerprint/components/RecentRegistrations.tsx',
  'fingerprint/components/RegistrationWires.tsx',
  'fingerprint/components/Steps.tsx',
  'fingerprint/components/TransferStep.tsx',
  'pages/StatusDecisionsPage.tsx',
  'components/StatusDecisionDialog.tsx',
  'components/status-decision-form.ts',
  'components/cairo-instant.ts',
].map((file) => [file, readFileSync(resolve(HERE, file), 'utf8')] as const);

const declaredPaths = (): string[] =>
  [...ROUTES.matchAll(/path="([^"*]+)"/g)].flatMap((m) => (m[1] === undefined ? [] : [m[1]]));

describe('Attendance routes', () => {
  const paths = declaredPaths();

  it('declares the AT-1 + AT-6 + AT-D4 surface, the phone check-in screens, the officer worklist, and nothing unshipped', () => {
    // `devices` is AT-D4, the device health screen. It is the page `attendanceDevice.view` and
    // `attendanceDevice.manage` had been waiting for since AT-D1, where they were declared
    // deliberately page-less rather than parked on an unrelated screen. `areas`, `mobile-devices`
    // and `punch-attempts` are the phone check-in's three HR screens (D13). `status-decisions` is
    // the status officer's worklist (attendance-status-officers-design.md §4.9). `accounts` is
    // «الحسابات والبصمة».
    expect(paths.sort()).toEqual(
      [
        'accounts',
        'areas',
        'assignments',
        'daily',
        'devices',
        'employees/:id',
        'fingerprint-registration',
        'me',
        'mobile-devices',
        'punch-attempts',
        'regularizations',
        'shifts',
        'status-decisions',
        'working-hours',
      ].sort(),
    );
  });

  it('gates every administrative route behind its permission, and two without one', () => {
    const guarded = [...ROUTES.matchAll(/<RequirePermission permission="([^"]+)">/g)].map(
      (m) => m[1],
    );
    // daily + employees/:id share one guard (an Outlet), so ten guards cover eleven admin routes.
    // «ساعات العمل» is not among them: its address only redirects to «الإعدادات», which guards it.
    expect(guarded.sort()).toEqual(
      [
        'attendance.assign',
        'attendance.decideAsStatusOfficer',
        'attendance.manageShifts',
        'attendance.view',
        'attendanceAccount.view',
        'attendanceArea.view',
        'attendanceAttempt.view',
        'attendanceDevice.view',
        'attendanceFingerprint.register',
        'attendanceMobileDevice.view',
      ].sort(),
    );
    // `me` and the index render My Attendance with no permission — deliberately.
    expect(ROUTES).toContain('<Route index element={<MyAttendancePage />} />');
    expect(ROUTES).toContain('<Route path="me" element={<MyAttendancePage />} />');
    // The correction queue is a direct manager's too, who holds no key: its own tabs keep theirs.
    expect(ROUTES).toContain(
      '<Route path="regularizations" element={<RegularizationQueuePage />} />',
    );
  });

  it('reads the daily sheet and the employee month under the same key the API checks', () => {
    // Both hit GET /hr/attendance/days, which authorizes `attendance.view` and scopes by it.
    const outlet = ROUTES.slice(ROUTES.indexOf('attendance.view'));
    expect(outlet).toContain('path="daily"');
    expect(outlet).toContain('path="employees/:id"');
  });

  it('gates on attendance keys only — never on another module’s', () => {
    for (const [, source] of [...SOURCES, ['routes.tsx', ROUTES] as const]) {
      for (const match of source.matchAll(/permission="([^"]+)"/g)) {
        const key = match[1] ?? '';
        expect(
          // `attendanceDevice.*`, `attendanceArea.*`, `attendanceMobileDevice.*` and
          // `attendanceAttempt.*` are resources of this same module — sibling keys, not another
          // module's. The prefix differs because the RESOURCE differs.
          /^attendance[A-Za-z]*\./.test(key) || key.startsWith('branch.') || key.startsWith('section.'),
          `${key} is not an attendance (or org-lookup) key`,
        ).toBe(true);
      }
    }
  });

  // The decision buttons are the two-step chain's UI. They may only be offered on a PENDING
  // request; the server refuses the rest, and offering them would be a promise it breaks.
  it('offers a decision only while a request is pending', () => {
    const table = SOURCES.find(([file]) => file.endsWith('RegularizationsTable.tsx'))?.[1] ?? '';
    expect(table).toContain("r.status === 'pendingManager' || r.status === 'pendingHr'");
  });

  // §1/D5: Attendance is quantities. Not one of these screens may name a price. Comments are
  // stripped first — the ban is on what the screen DOES, and the prose above says "no rate" a
  // lot, which is the opposite of a violation.
  it('never renders money, a rate or a multiplier', () => {
    const stripComments = (source: string): string =>
      source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
    for (const [file, source] of SOURCES) {
      expect(stripComments(source), `${file} must not price anything`).not.toMatch(
        /formatMoney|currency|EGP|salary|\brate\b|multiplier|payslip/i,
      );
    }
  });

  // The overtime dialog releases MINUTES and shows the derived ceiling; the server holds the same
  // bound. A screen that let a user ask for more would only produce a 422.
  // Where nothing is derived any more (working times off) what was approved is the bound: it can be
  // lowered, never raised.
  it('bounds the overtime dialog by the derived minutes, or by what was approved', () => {
    const dialog = SOURCES.find(([file]) => file.endsWith('OvertimeApprovalDialog.tsx'))?.[1] ?? '';
    expect(dialog).toContain('parsed > ceiling');
    expect(dialog).toContain('max={ceiling}');
    expect(dialog).toContain('Math.max(day.overtimeMinutes, day.approvedOvertimeMinutes)');
    // And it does not say the engine derived what was only approved.
    expect(dialog).toContain('day.approvedOvertimeMinutes > day.overtimeMinutes');
  });

  // My Attendance must never read the scoped endpoints: `/me` is the whole own-scope guarantee.
  it('keeps My Attendance on the own-scope endpoints only', () => {
    const page = SOURCES.find(([file]) => file.endsWith('MyAttendancePage.tsx'))?.[1] ?? '';
    // `useMyAttendancePeriod` replaced `useMyAttendanceDays`: the screen reads one entry per
    // calendar date rather than a page of stored rows, and `/days/me/period` is own-scope by
    // construction in exactly the way `/days/me` was — the employee comes from the login and the
    // query cannot name one.
    expect(page).toContain('useMyAttendancePeriod');
    expect(page).toContain('useMyRegularizations');
    expect(page).not.toContain('useAttendanceDays(');
    expect(page).not.toContain('useAttendanceEmployeePeriod(');
    expect(page).not.toContain('employeeId:');
    // The photo too: `/hr/employees/:id/photo` asks for `employee.view`, which an employee does not
    // hold, so reading it from here was a 403 and an audited `permissionDenied` on every visit.
    expect(page).toContain('useMyPhotoUrl()');
    expect(page).not.toContain('useEmployeePhotoUrl');
  });
});

describe('Attendance navigation matches the routes that exist', () => {
  const navRows = [...SEED.matchAll(/route:\s*'(\/attendance[^']*)'/g)].flatMap((m) =>
    m[1] === undefined ? [] : [m[1]],
  );
  const paths = declaredPaths();

  it('points every attendance row at a declared route', () => {
    expect(navRows.length).toBeGreaterThan(0);
    for (const route of navRows) {
      expect(paths, `${route} has no route`).toContain(route.replace('/attendance/', ''));
    }
  });

  it('carries a row for each of the ten administrative screens', () => {
    // «ساعات العمل» is not one of them: it is a tab of «الإعدادات» (`HR_SETTINGS_HUB`).
    expect(navRows.sort()).toEqual(
      [
        '/attendance/daily',
        '/attendance/regularizations',
        // The status officer's worklist — shown to whoever holds the officer key, no one else.
        '/attendance/status-decisions',
        '/attendance/shifts',
        '/attendance/assignments',
        // D13 — the phone check-in's three HR screens.
        '/attendance/areas',
        '/attendance/mobile-devices',
        '/attendance/punch-attempts',
        '/attendance/fingerprint-registration',
        '/attendance/accounts',
      ].sort(),
    );
  });

  // The Fleet FW-1 rule, held per row: a row advertises its screen only to whoever the screen's
  // own guard lets in — the row's key and the route's key are the same key.
  it('keys each phone check-in row, and the officer’s, on the permission its route guard checks', () => {
    const rowKey = (route: string): string | undefined =>
      new RegExp(`route: '${route}',[\\s\\S]{0,200}?permission: '([^']+)'`).exec(SEED)?.[1];
    const guardKey = (path: string): string | undefined =>
      new RegExp(`path="${path}"[\\s\\S]{0,120}?permission="([^"]+)"`).exec(ROUTES)?.[1];
    for (const [path, key] of [
      ['areas', 'attendanceArea.view'],
      ['mobile-devices', 'attendanceMobileDevice.view'],
      ['punch-attempts', 'attendanceAttempt.view'],
      ['fingerprint-registration', 'attendanceFingerprint.register'],
      ['accounts', 'attendanceAccount.view'],
      // The owner: «هو بس اللى يظهرله صفحة تحديد موقف موظفين» — the row and the page, one key.
      ['status-decisions', 'attendance.decideAsStatusOfficer'],
    ] as const) {
      expect(rowKey(`/attendance/${path}`), path).toBe(key);
      expect(guardKey(path), path).toBe(key);
    }
  });

  // The morning reminder opens the worklist (§4.7): its target must be a page this module declares,
  // or the bell would send the officer to a 404.
  it('sends the officer’s morning reminder to a declared route', () => {
    const target = notificationTargetPath(
      {
        moduleId: 'hr',
        entityType: 'attendanceStatusDecisions',
        entityId: '64b7f0c2a1b2c3d4e5f60701',
      },
      'n-1',
    );
    expect(target).toBe('/attendance/status-decisions');
    expect(paths).toContain(target.replace('/attendance/', ''));
  });

  // A correction waiting for a manager opens the queue, its answer the employee's own page.
  it('sends a correction’s notices to declared routes', () => {
    const target = (entityType: string): string =>
      notificationTargetPath(
        { moduleId: 'hr', entityType, entityId: '64b7f0c2a1b2c3d4e5f60701' },
        'n-1',
      );
    expect(target('attendanceRegularizationToDecide')).toBe('/attendance/regularizations');
    expect(target('attendanceRegularizationAnswer')).toBe('/attendance/me');
    expect(paths).toEqual(expect.arrayContaining(['regularizations', 'me']));
  });

  // My Attendance is reachable by every employee login, so a permission-keyed row would either
  // advertise it to nobody or demand a key it does not need. My Leave has none either.
  it('gives self-service no navigation row', () => {
    expect(navRows).not.toContain('/attendance/me');
  });
});
