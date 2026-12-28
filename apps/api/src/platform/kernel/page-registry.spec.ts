// The page registry as this repository actually declares it, across every module.
//
// `packages/contracts` can only see the platform's own pages — a module declares its own, and the
// full registry is only assembled when modules register. That assembly is what boot validates and
// what the role matrix will render, so it is asserted here where every manifest is importable.
//
// The counts are deliberately exact. A permission added without a `pageId`, or a page declared and
// never pointed at, moves a number in this file and fails with the name of what moved — which is
// the whole reason to state them rather than assert "greater than zero".
import { describe, expect, it } from 'vitest';
import { platformPages, platformPermissions, validatePageRegistry } from '@ecms/contracts';
import { fleetModule } from '../../modules/fleet/fleet.module';
import { hrModule } from '../../modules/hr/hr.module';
import { itModule } from '../../modules/it/it.module';

const MODULES = [hrModule, fleetModule, itModule];
const pages = [...platformPages, ...MODULES.flatMap((m) => m.pages ?? [])];
const permissions = [...platformPermissions, ...MODULES.flatMap((m) => m.permissions)];

describe('the assembled page registry', () => {
  it('is valid — the same call the boot makes, over every module in the repository', () => {
    expect(validatePageRegistry(pages, permissions)).toEqual([]);
  });

  // ADR-032 added one page (`platform.delegation`) carrying one key (`delegation.manage`).
  // The custody acknowledgment's national ID added one key and no page (see below).
  // Fleet's licensing expenses (مصروفات التراخيص) added one page and its four keys.
  // Fleet's vehicle supply contracts (عقود توريد السيارات) added one page and its five keys.
  // Changing an employee's code by hand (`employee.changeCode`, ADR-017 amended) added one key and
  // no page — it is a power over the employees screen.
  // Emptying an applicant's documents folder (`applicantDocument.delete`) added one key and no
  // page — it is a power over the applicant documents screen (see below).
  // Correcting a branch code (`branch.changeCode`, ADR-017 amended 2026-11-03) added one key and no
  // page — it is a power over the branches screen.
  // The active users page («المستخدمين النشطين») added one page and its one key, `activeUser.view`.
  // IT's vehicle device checks («فحص أجهزة السيارة», FR-21) added one page and its one key,
  // `itVehicleCheck.create`.
  // Their dashboard («فحص أجهزة السيارات») added two keys and no page, `itVehicleCheck.view` and
  // `.delete`, on the same `it.vehicle-checks`.
  // HR's «مسميات الوظائف لدى التأمينات» (A28) added one page and its one key, `insuranceJobTitle.manage`.
  // HR's «مستندات مطلوبة للتعيين» added one page and its one key, `hiringRequirement.manage`. The
  // screen behind it is still a placeholder, and the page is declared anyway: a hub tab needs a
  // page or it can be granted to nobody deliberately, and a page needs a key or
  // `validatePageRegistry` refuses it as `empty-page`. Borrowing `recruitmentForm.manage` would
  // have moved no number here and left the role matrix describing the wrong screen.
  // «مسح نهائي» adds ONE key and no page: `employee.purge` is the authority to erase a person
  // from the system, which is a power over the employees screen rather than a screen of its own.
  // Break-glass, and deliberately implied by nothing — holding every other employee key grants
  // hiring, paying, transferring and dismissing; none of them grants making somebody never have
  // been.
  // And «مسح نهائي» for a CANDIDATE adds one more: `applicant.purge`, a power over the applicants
  // screen rather than a screen of its own. Its own key beside `applicant.delete` on purpose —
  // that one sets `isDeleted` and can be undone, this one erases the record, the stages, the offer,
  // the portal login and the photographs of an ID card.
  // IT's mobile lines and consumables («فى الصلاحيات مش لاقى حاجة لـ /consumables ولا
  // /mobile-lines», 2026-11-17) added two pages and nine keys: `itMobileLine.*` (view, create,
  // edit, assign, viewNationalId) on `it.mobile-lines`, `itConsumable.*` (view, create, edit,
  // assign) on `it.consumables` — the screens that rode `itAsset.*` until then.
  //
  // Stage 3's two day-decision keys then arrive WITH the screen that uses them — they route to
  // `hr.attendance-regularizations`, which gained a fourth tab for the queue — so both land in the
  // assigned count below and the unassigned one does not move.
  // The phone check-in (D13) added three pages and their five keys: the areas (`view`, `manage`),
  // the registered phones (`view`, `revoke`) and the refused attempts (`view`).
  // IT's fingerprint machines added one page and its five keys (`itFingerprint.view`, `.operate`,
  // `.manage`, `.transfer`, `.agent`), all on `it.fingerprint-machines`.
  // IT's employee tasks (FR-23) added one page and its two keys (`itEmployeeTask.view`, `.assign`),
  // both on `it.employee-tasks`.
  // Fleet's drivers' extra shifts added one page and its four keys (`fleetDriverExtra.view`,
  // `.create`, `.edit`, `.delete`), all on `fleet.driver-extras`.
  // Fleet's «الرئيسية» (2026-12-13) added one page and its one key, `fleetDashboard.view`, on
  // `fleet.dashboard` — the screen existed; what is new is that it can be granted on its own.
  // «مسؤولو المواقف» part 3 then added ONE key and no page: `attendance.decideAsStatusOfficer`, the
  // officer's key, arrived with the officer's API and before the officer's screen; part 5 added
  // that screen's page and no key.
  // «إضافة شخص للكشف» added two keys and no page: `securityCheck.addToList` and
  // `securityCheck.viewIdCard`, which stay with the rest of their resource (see below).
  // «البرمجيات والإصدارات» added one page and its two keys, `softwareStack.view` and the special
  // `softwareStack.check`, both on `platform.stack`.
  it('declares 102 pages over 364 permissions', () => {
    // The 89th is `hr.attendance-devices` (AT-D4), and it adds NO key: it is the screen the two
    // `attendanceDevice` keys were declared for in AT-D1 and left waiting on. A page arriving
    // without a permission is the healthy direction — a screen built for keys that already
    // existed, rather than a key invented to give a page something to guard.
    //
    // The 90th is «ساعات العمل» (`hr.working-hours`, 22 November), and it arrives WITH its own key,
    // `attendance.manageWorkingHours` — the `hiringRequirement` shape. Not the shift catalog's
    // key: saving a department's hours re-derives its unfrozen days and payroll reads what that
    // writes, which managing the catalog never does, so the matrix has to name them apart.
    // The 91st to 93rd are the phone check-in's areas, registered phones and refused attempts.
    // The 94th is IT's fingerprint machines (`it.fingerprint-machines`).
    // The 95th is IT's employee tasks (`it.employee-tasks`).
    // The 96th is Fleet's drivers' extra shifts (`fleet.driver-extras`).
    // The 97th is Fleet's «الرئيسية» (`fleet.dashboard`).
    // The 98th is «مسؤولو المواقف» (`hr.status-officers`), WITH its own key,
    // `attendance.manageStatusOfficers` (attendance-status-officers-design.md §4.2).
    // The 99th is «تحديد موقف الموظفين» (`hr.attendance-status-decisions`), the officer's worklist,
    // and it adds NO key: `attendance.decideAsStatusOfficer` was declared for it in part 3 — the
    // `hr.attendance-devices` shape again.
    // The 100th is «البرمجيات والإصدارات» (`platform.stack`, /system/stack), WITH its two keys.
    // 357 keys: `applicantDocument.fixAllCards` («Fix every ID card photo») adds a key and no
    // page — it is a button on the applicant documents screen.
    // 358: `evaluation.reopenIssued` («إرجاع إلى مسودة», Super Admin only) — a button on a batch.
    // The 101st is «تسجيل البصمات» (`hr.fingerprint-registration`), WITH its one key,
    // `attendanceFingerprint.register`.
    // The 102nd is «استعلام عن أشخاص» (`hr.inquiry`, /inquiry), WITH its own key, `inquiry.view`.
    // The 103rd is «البديل في الإجازات» (`hr.leave-substitutes`), WITH its own key.
    // The 104th is «الحسابات والبصمة» (`hr.attendance-accounts`), WITH its own key.
    // The 105th is «الرئيسية» in HR (`hr.dashboard`, /hr-dashboard), WITH its own key.
    expect(pages).toHaveLength(105);
    // 359: `applicant.importPast` («رفع المتقدمين السابقين») — a button on the applicants page.
    // 360: `fleetViolation.nameDriver` («تحديد سائق المخالفة المجهولة») — a button on the
    // violations page.
    // 361: `attendanceFingerprint.register`, with its page.
    // 363: `fleetDriver.editLicenseExpiry` and `fleetDriver.uploadLicenseImage` — the licence date
    // and picture a branch user keeps current on the drivers page.
    // 364: `inquiry.view`, WITH its page.
    // 365: `employee.export` («تصدير Excel») — a button on the employees page.
    // 366: `jobTitle.manageReporting` («تحديد تبعية المسميات الوظيفية») — a button on the org chart.
    // 367: `leave.manageSubstitutes`, WITH its page.
    // 368: `attendanceAccount.view`, WITH its page.
    // 367: `performanceReview.assess` went away — being named a review's evaluator is the permission.
    // 368: `hrDashboard.view`, WITH its page.
    expect(permissions).toHaveLength(368);
  });

  /**
   * Two movements, in opposite directions, and both are what this number exists to show.
   *
   * P-HR-06-B moved three keys off the unassigned list WITHOUT adding any: `employeeLoan.*` found a
   * home because a screen was built for them, not because a key was invented to fill a page.
   * P-HR-10 then added two keys and no page — `payrollRun.approve` and `payrollRun.pay` both point
   * at `hr.payroll-runs`, because a lifecycle needs a key per transition and not a screen per one.
   *
   * P-ORG-1 moved it the other way for the first time: `jobPosition.*` took four keys and one page
   * WITH it. The unassigned count is untouched at 25 — every key that left had a home.
   *
   * Notification rules add two keys and one page, both assigned: `view` and `manage` are separate
   * powers over the same screen, which is exactly the shape a page is for.
   *
   * P-HR-REQ adds five keys and one page, all five assigned: four CRUD verbs and `approve`, which
   * decides both steps of one lifecycle. The unassigned count stays at 25 — the same test P-ORG-1
   * passed in the other direction.
   *
   * P-HR-TRN adds five keys and two pages, all five assigned, and the unassigned count does not
   * move. `trainingCourse.manage` administers the catalogue screen; the four `trainingSession.*`
   * keys point at the sessions screen, including `conduct`, which is a key per transition rather
   * than a screen per transition — the same shape P-HR-10 established for the payroll lifecycle.
   *
   * Its T3 adds three keys and one page, all three assigned. `trainingNomination.decide` covers
   * the seat as well as the request — putting somebody in directly and approving a nomination for
   * them are the same act with and without the paperwork — so the count moves by three and not by
   * the four a key-per-endpoint reading would predict.
   *
   * The licensing board (التراخيص) adds two keys and one page, both assigned and the unassigned
   * count untouched: `fleetLicensing.view` and `.mark` are separate powers over one screen —
   * reading which papers are still out is a supervisor's question, ticking one is the act of the
   * person who carried them — which is exactly the shape a page is for.
   *
   * The insurance notices (الإخطارات) add four keys and one page: view, create, edit and delete
   * over the one screen that fills an insurer's form. All four are assigned, so the unassigned
   * count does not move.
   *
   * The dealership screen (التوكيل) adds three keys and one page: view, edit and delete. No
   * `create` — its rows are opened by the workshop check-out, never by hand.
   *
   * Fuel cards add nine keys over two pages: the card registry (view, create, edit, delete,
   * reveal the password) and the charging screen (view, request, approve, transfer) — keeping the
   * card list and releasing money onto a card are two jobs.
   *
   * Its T4 adds ONE key and one page. There is no `trainingRecord.create`, because nobody creates
   * a record directly — it is written by completing a session, and a key that could mint one would
   * be a way to claim somebody was taught something without a session ever having run. No `edit`
   * and no `delete` either: a record says what somebody was taught, and that is not revised.
   *
   * The custody acknowledgment adds ONE key and no page: `itAsset.viewNationalId` decides who sees
   * the holder's national ID on a receipt (Security Architecture §3's sensitive-data grant). It is
   * a power over the assets screen's receipts, not a screen, so it routes to `it.assets` and the
   * unassigned count does not move.
   *
   * The vehicle supply contracts (عقود توريد السيارات) add five keys and one page: view, create,
   * edit, delete and `receive` — recording a delivery of cars against a contract is its own power
   * over the same screen. All five are assigned, so the unassigned count does not move.
   *
   * `employee.changeCode` adds ONE key and no page: changing a code by hand is a power over the
   * employees screen, routed to `hr.employees` with the rest of `employee.*`, so the unassigned
   * count does not move.
   *
   * `applicantDocument.delete` adds ONE key and no page: emptying a candidate's documents folder
   * is a power over the applicant documents screen, routed to `hr.applicant-documents` with the
   * rest of `applicantDocument.*`, so the unassigned count does not move either.
   *
   * `branch.changeCode` adds ONE key and no page: correcting a branch code is a power over the
   * branches screen, routed to `platform.branches` with the rest of `branch.*`.
   *
   * The active users page adds ONE key and one page: `activeUser.view`, on `platform.active-users`,
   * built in the same change as the screen it describes. Assigned, so the unassigned count does
   * not move.
   *
   * IT's vehicle device checks add ONE key and one page: `itVehicleCheck.create`, on
   * `it.vehicle-checks`, built in the same change as the phone form it opens. Its `view` and
   * `delete` arrive with the dashboard that uses them. Assigned, so the unassigned count does not
   * move.
   *
   * The vehicle checks dashboard adds TWO keys and no page: `itVehicleCheck.view` (the figures, the
   * reports, their photos) and `itVehicleCheck.delete` (a wrong report), arriving WITH the screen
   * that uses them, as promised above. Both route to `it.vehicle-checks`, whose route is now that
   * dashboard, so the unassigned count does not move.
   *
   * The mobile lines and the consumables add NINE keys and two pages, every key arriving WITH its
   * page: the two screens existed and rode `itAsset.*`, and what changed is that each is now a row
   * of the role matrix an administrator can grant on its own. Five on `it.mobile-lines` (the line
   * receipt's national ID is its own sensitive-data grant there, as the device receipt's is on
   * `it.assets`), four on `it.consumables`. The unassigned count does not move.
   *
   * The phone check-in (D13) adds five keys over three pages, every one assigned, in the change
   * that routes the three screens: `attendanceArea.view`/`.manage` on the areas, and
   * `attendanceMobileDevice.view`/`.revoke` on the registered phones — no `approve`, because a
   * phone is the person's the moment they register it — and `attendanceAttempt.view` on the
   * refused attempts. The unassigned count does not move.
   *
   * IT's fingerprint machines add five keys over one page, every one assigned to
   * `it.fingerprint-machines` — the link accounts' `agent` included, since the branch servers
   * report to that page's endpoints. The unassigned count does not move.
   *
   * IT's employee tasks add two keys over one page, both assigned to `it.employee-tasks`. The
   * unassigned count does not move.
   *
   * Fleet's drivers' extra shifts add four keys over one page, every one assigned to
   * `fleet.driver-extras`. The unassigned count does not move.
   *
   * Fleet's «الرئيسية» adds ONE key and one page: `fleetDashboard.view` on `fleet.dashboard`, the
   * key that opens /fleet («اقدر افتحها لناس معينه وناس لا زى اى شاشة», 2026-12-13). Assigned, so
   * the unassigned count does not move.
   *
   * «تحديد موقف الموظفين» adds one page and no key: the officer's screen, built for the key part 3
   * declared without one, moves `attendance.decideAsStatusOfficer` from the unassigned count to
   * the assigned one — the `employeeLoan` movement.
   *
   * «البرمجيات والإصدارات» adds TWO keys and one page: `softwareStack.view` and
   * `softwareStack.check`, both on `platform.stack`, built in the same change as the screen they
   * open. Assigned, so the unassigned count does not move.
   *
   * `fleetViolation.nameDriver` adds ONE key and no page: naming the driver of an «مجهول» fine is
   * a power over the violations screen, routed to `fleet.violations` with the rest of
   * `fleetViolation.*`, so the unassigned count does not move.
   *
   * `fleetDriver.editLicenseExpiry` and `fleetDriver.uploadLicenseImage` add two keys and no page:
   * each is a power over the drivers screen, routed to `fleet.drivers` with the rest of
   * `fleetDriver.*`, so the unassigned count does not move.
   */
  it('assigns 335 permissions to a page and leaves 29 deliberately unassigned', () => {
    const assigned = permissions.filter((p) => p.pageId !== null);
    // `hiringRequirement.manage` arrives WITH its page, so it lands here and the unassigned count
    // below does not move — the same shape as `insuranceJobTitle.manage` before it.
    // `employee.purge` routes to `hr.employees`, the screen its button sits on, so it lands here
    // and the unassigned count below does not move.
    // 305: AT-D4 routed `attendanceDevice.view` and `attendanceDevice.manage` to the health screen
    // it built for them, so two keys moved from the unassigned list to this one and the total did
    // not change. This is the `employeeLoan` movement again — keys find a home when a screen is
    // built for them, never because a page was invented to collect them.
    // 306: «ساعات العمل» arrives WITH its screen, so `attendance.manageWorkingHours` lands here and
    // the unassigned count below does not move — the `hiringRequirement.manage` shape again.
    // 311: the phone check-in's five keys, each WITH its screen.
    // 316: IT's fingerprint machines' five keys, each WITH its screen.
    // 318: IT's employee tasks' two keys, each WITH its screen.
    // 322: Fleet's drivers' extra shifts' four keys, each WITH its screen.
    // 323: Fleet's «الرئيسية» key, WITH its page.
    // 324: «مسؤولو المواقف»'s key, WITH its settings tab.
    // 325: the status officer's key, routed to the screen part 5 built for it.
    // 327: «البرمجيات والإصدارات»'s two keys, WITH their page.
    // 328: «Fix every ID card photo»'s key, on the applicant documents page it is a button of.
    // 329: `evaluation.reopenIssued`, on the evaluations page its resource already belongs to.
    // 330: `applicant.importPast`, on the applicants page.
    // 331: `fleetViolation.nameDriver`, on the violations page its resource already belongs to.
    // 332: `attendanceFingerprint.register`, WITH its page.
    // 334: the two licence keys, on the drivers page their resource already belongs to.
    // 335: `inquiry.view`, WITH its page.
    // 336: `employee.export`, on the employees page its resource already belongs to.
    // 337: `jobTitle.manageReporting`, on the job titles page its resource already has.
    // 338: `leave.manageSubstitutes`, WITH its page.
    // 339: `attendanceAccount.view`, WITH its page.
    // 338: `performanceReview.assess` went away, off the performance reviews page.
    // 339: `hrDashboard.view`, WITH its page.
    expect(assigned).toHaveLength(339);
    // P-HR-APP added two keys and no page, which is the movement this number is here to show: the
    // portal's own key belongs to accounts outside the company and has no staff screen at all, and
    // sending a candidate their link is an action on the applicant screen rather than a screen.
    //
    // Its phase 3 added three the same way and deliberately did NOT route them: the review screen
    // was phase 4, and assigning keys to a page that does not exist would make this registry
    // describe a system nobody can open. Phase 4 built that screen, so the three moved here — in
    // the change that built it, exactly as `employeeLoan` did and never before.
    // The roster import adds ONE key and no page: `employee.importRoster` is a button on the
    // employees list, so it routes to `hr.employees` and the unassigned count does not move. It is
    // its own key rather than `registerDirect` because one upload adds people, rewrites personal
    // data and moves staff across the whole registry — a different amount of authority from
    // onboarding one walk-in hire, and one that should be grantable and revocable on its own.
    //
    // AT-D1 added two: `attendanceDevice.view` and `.manage`. They are unassigned for the reason
    // this list exists to record — the screen they belong on is the device HEALTH screen, and
    // health is AT-D4. Routing them to an unrelated page to keep a number still would make this
    // registry describe a system nobody can open.
    //
    // «إضافة شخص للكشف» added two more the same way: `securityCheck.addToList` and
    // `securityCheck.viewIdCard`. The whole `securityCheck` resource has no page of its own — its
    // acts live on the evaluation-batch and evaluation screens, which every phase shares — so the
    // two stay with their resource under Other / Unassigned rather than inventing a page for them.
    expect(permissions.length - assigned.length).toBe(29);
  });

  it('splits the pages across the four modules as declared', () => {
    const byModule = new Map<string, number>();
    for (const page of pages) byModule.set(page.moduleId, (byModule.get(page.moduleId) ?? 0) + 1);
    // IT's tenth page is the vehicle device checks (`it.vehicle-checks`, FR-21) — the form's page,
    // whose route the dashboard took over (2026-11-10): one page, not a second. Its eleventh and
    // twelfth are the mobile lines and the consumables (2026-11-17), screens that had been there
    // for weeks inside «الأصول»'s grants and became rows of their own.
    // HR's 39th is «مستندات مطلوبة للتعيين» — a reserved settings tab whose screen is not built
    // yet, counted because the authority over it is administered from today.
    // HR's 40th is «أجهزة البصمة» (`hr.attendance-devices`, AT-D4): the unmatched machine ids, the
    // link and ignore actions, and the backfill's progress.
    // HR's 41st is «ساعات العمل» (`hr.working-hours`, 22 November) — a tab of «الإعدادات» that sets
    // the hours each department owes for the employees with no shift assignment.
    // HR's 42nd to 44th are the phone check-in's three screens (D13), and its 45th «مسؤولو المواقف»
    // (`hr.status-officers`), another tab of «الإعدادات». Its 46th is the officer's worklist
    // «تحديد موقف الموظفين» (`hr.attendance-status-decisions`).
    // HR's 47th is «تسجيل البصمات» (`hr.fingerprint-registration`).
    // Its 48th is «استعلام عن أشخاص» (`hr.inquiry`), and its 49th «البديل في الإجازات»
    // (`hr.leave-substitutes`), a tab of «الإعدادات». Its 50th is «الحسابات والبصمة»
    // (`hr.attendance-accounts`), and its 51st «الرئيسية» (`hr.dashboard`).
    // IT's thirteenth is the fingerprint machines (`it.fingerprint-machines`), and its fourteenth
    // the employee tasks (`it.employee-tasks`).
    // Fleet's twentieth is the drivers' extra shifts (`fleet.driver-extras`), its twenty-first
    // «الرئيسية» (`fleet.dashboard`).
    // The platform's nineteenth is «البرمجيات والإصدارات» (`platform.stack`, /system/stack).
    expect(Object.fromEntries(byModule)).toEqual({ platform: 19, hr: 51, fleet: 21, it: 14 });
  });

  // Named rather than counted, because "which permissions have no home" is the question a reviewer
  // actually asks — and because every one of these is a decision (D1) rather than an oversight.
  it('leaves exactly the resources with no administration screen unassigned', () => {
    const unassigned = [
      ...new Set(permissions.filter((p) => p.pageId === null).map((p) => p.resource)),
    ].sort();
    expect(unassigned).toEqual(
      [
        // Attendance is PARTIALLY assigned by design. Four screens carry their keys (shifts and
        // assignments from AT-1, the daily sheet and the regularization queue from AT-6); what
        // stays unassigned is the set with no administration screen of its own — the punch and
        // recompute repair tools, self-service filing, and the overtime release, each of which
        // acts from a surface the caller already stands on.
        'attendance',
        // `attendanceDevice` LEFT this list in AT-D4, exactly as the note here predicted it would:
        // «API-only until AT-D4 builds the health screen it belongs on — and it will leave this
        // list in that change, the way `employeeLoan` did and never before». The screen is
        // `/attendance/devices`, and both keys point at it.
        // `employeeLoan` LEFT this list in P-HR-06-B, in the change that routed its screen — the
        // same way `setting`, `notificationTemplate` and the log streams left it, and never before.
        // Phase A's entry here was true when it was written: the only surface was a tab on the
        // employee profile. It stopped being true the moment `/payroll/employee-loans` existed.
        //
        // No administration screen at all, and never has been. `setting` left this list in P8,
        // `notificationTemplate` in P10 and the two log streams in P11, each in the change that
        // routed its screen — never before it.
        'file',
        'fileCategory',
        'scheduledTask',
        // Recruitment stages that live inside the pipeline rather than on a surface of their own.
        'drivingTest',
        'medicalCheck',
        'securityCheck',
        // P-HR-APP. `applicantPortal` is held by accounts OUTSIDE the company — there is no staff
        // screen it could point at, and giving it one would be inventing a page to satisfy a
        // counter. `applicantPortalAdmin` is one button on the applicant screen (D-APP-3ب), and a
        // button is not a page.
        'applicantPortal',
        'applicantPortalAdmin',
      ].sort(),
    );
  });

  it('gives every page a name in both locales', () => {
    for (const page of pages) {
      expect(page.name.en.trim(), page.id).not.toBe('');
      expect(page.name.ar.trim(), page.id).not.toBe('');
    }
  });

  it('never lets two pages claim the same route', () => {
    const routes = pages.flatMap((p) => (p.route === undefined ? [] : [p.route]));
    expect(new Set(routes).size).toBe(routes.length);
  });

  // D3: the four catalogs with no screen of their own sit on the page that manages them, rather
  // than becoming pages that would render as a row holding a single checkbox.
  it('attaches the small catalogs to the page that administers them', () => {
    const pageOf = (key: string): string | null =>
      permissions.find((p) => p.key === key)?.pageId ?? null;
    expect(pageOf('contractType.manage')).toBe('hr.contracts');
    expect(pageOf('hiringDocumentType.manage')).toBe('hr.hiring-documents');
    expect(pageOf('itMaintenancePlan.manage')).toBe('it.maintenance');
  });

  // 2026-11-17: the two IT screens that rode the asset grants are pages of their own, right after
  // the assets and in the rail's order — and every one of their keys sits on its own screen's page,
  // none on «الأصول».
  it('gives the mobile lines and the consumables their own pages, after the assets', () => {
    const order = pages
      .filter((p) => p.moduleId === 'it')
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
      .map((p) => p.id);
    expect(order.slice(0, 4)).toEqual([
      'it.assets',
      'it.mobile-lines',
      'it.consumables',
      'it.help-desk',
    ]);
    const keysOn = (pageId: string): string[] =>
      permissions
        .filter((p) => p.pageId === pageId)
        .map((p) => p.key)
        .sort();
    expect(keysOn('it.mobile-lines')).toEqual(
      [
        'itMobileLine.view',
        'itMobileLine.create',
        'itMobileLine.edit',
        'itMobileLine.assign',
        'itMobileLine.viewNationalId',
      ].sort(),
    );
    expect(keysOn('it.consumables')).toEqual(
      [
        'itConsumable.view',
        'itConsumable.create',
        'itConsumable.edit',
        'itConsumable.assign',
      ].sort(),
    );
    expect(keysOn('it.assets').every((key) => key.startsWith('itAsset.'))).toBe(true);
  });

  // «انا عاوز كلمة الشاشة الرئيسيه دى اللى هى فى الحركة اللى هى الداش بورد اقدر افتحها لناس معينه
  // وناس لا زى اى شاشة» (the owner, 2026-12-13). The roles editor draws module → page → key, so the
  // key sits under «الحركة» (the module), on the page «الرئيسية», first in the module's order — and
  // it is the ONLY key on that page: every part inside keeps the key of its own screen.
  it("gives Fleet's «الرئيسية» its own page, first under «الحركة», holding its one key", () => {
    expect(fleetModule.name).toEqual({ en: 'Fleet', ar: 'الحركة' });
    const page = pages.find((p) => p.id === 'fleet.dashboard');
    expect(page).toEqual({
      id: 'fleet.dashboard',
      moduleId: 'fleet',
      name: { en: 'Home', ar: 'الرئيسية' },
      route: '/fleet',
      sortOrder: 5,
    });
    const order = pages
      .filter((p) => p.moduleId === 'fleet')
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
      .map((p) => p.id);
    expect(order[0]).toBe('fleet.dashboard');
    const keys = permissions.filter((p) => p.pageId === 'fleet.dashboard');
    expect(keys).toEqual([
      {
        key: 'fleetDashboard.view',
        resource: 'fleetDashboard',
        action: 'view',
        moduleId: 'fleet',
        name: { en: 'View fleet home', ar: 'عرض الرئيسية' },
        pageId: 'fleet.dashboard',
      },
    ]);
  });

  // A page is organizational. Nothing here may grow into an authorization axis — if it ever does,
  // it stops being true that adding a page grants nobody anything (ADR-026 is unchanged by P7-A).
  it('carries no grant, scope or actor of its own', () => {
    for (const page of pages) {
      expect(Object.keys(page).sort()).toEqual(expect.arrayContaining(['id', 'moduleId', 'name']));
      for (const forbidden of ['permissions', 'scope', 'grants', 'actor', 'breakGlass']) {
        expect(page, page.id).not.toHaveProperty(forbidden);
      }
    }
  });
});
