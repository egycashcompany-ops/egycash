// Security Administration module manifest — «إدارة الأمن»
// (docs/12-planning/security-module-design.md).
//
// The department that extracts the guards' professional-practice and weapon licences, keeps their
// papers, and logs what passes the gate. Delivered in slices, exactly as HR, Fleet and IT were;
// this manifest grows with each one rather than being replaced.
//
// SEC-1 was the head of the security file and nothing else: «بيانات الموظف الرئيسية», read whole
// from the platform directory, owning no collection at all. SEC-3 is the first slice that OWNS
// DATA — `security_weapon_licenses`, moved off the employee record by ADR-042 — and the first that
// ANSWERS about it: `registerWeaponLicenceSeam` is what lets HR's contract template print a
// guard's licence expiry without HR importing this module.
//
// SEC-2a is the packet's four letters: the department's real paperwork, and the first thing this
// module PRINTS. It needed no licence entity, because documents 1-4 print four facts SEC-1 already
// answers (delivery plan §3) — so the letters ship while Q3's vocabulary is still being settled.
//
// SEC-2 is the register those letters hang off: `security_professional_licenses`, one row per
// licence CYCLE, walking the five steps the owner gave «موقف إستخراج الرخصة» (§9 Q3). It opens
// itself when somebody is appointed — the one event this module subscribes to — and SEC-2a's
// letters file themselves against the cycle they were produced for.
//
// SEC-4 put HR's hiring documents on the security file through a platform seam, SEC-5 and SEC-5b
// added the gate logs and the incident log, and SEC-6 — this slice — closes the module with the
// dashboard and the seven reports the owner's sheet names. Every figure on it is counted at read
// time from the registers above, so the dashboard cannot disagree with the screen behind it.
//
// What is left is not a slice but a MIGRATION: ADR-042's contract steps (SEC-3c, SEC-4c) still
// wait on the weapon-licence backfill, which has not been run. Until it is, the register this
// module owns is empty while 254 employee records still carry their licence inline, and dropping
// the frozen columns would strand them.
import { declarePermissions, type PageDef, type PermissionDef } from '@ecms/contracts';
import { type ModuleManifest } from '../../platform/kernel/module-registry';
import { registerSecurityCompanyFigures } from './company-figures';
import { buildSecurityEmployeeDocumentsRouter } from './employee-documents';
import {
  buildSecurityEquipmentMovementsRouter,
  buildSecurityVisitorVisitsRouter,
  sweepExpiredVisitorVisits,
} from './gate-log';
import { buildSecurityIncidentsRouter } from './incidents';
import {
  buildSecurityLicenceRelativesRouter,
  sweepExpiredRelativesForms,
} from './licence-relatives';
import { buildSecurityEmployeesRouter } from './employees';
import { buildSecurityLicenceLettersRouter } from './licence-letters';
import {
  buildSecurityProfessionalLicencesRouter,
  registerPractisingLicenceSeam,
  securityProfessionalLicenceService,
} from './professional-licences';
import {
  buildSecurityReportsRouter,
  registerSecuritySettings,
  sweepExpiringSecurityLicences,
} from './reports';
import { buildSecurityWeaponsRouter } from './weapon-custody';
import { buildSecurityWeaponLicensesRouter, registerWeaponLicenceSeam } from './weapon-licenses';

// ADR-042 consequence 2 — registered at module load, as HR registers its directory seams, so a
// contract generated before anybody opens a Security screen still prints the authoritative expiry.
registerWeaponLicenceSeam();
// SEC-4b — the same, for «مزاولة المهنة»: Operations' crew board reads the practising licence
// through the platform rather than keeping its own two flags true.
registerPractisingLicenceSeam();
// SEC-6 — the two warning windows, declared before boot resolves a value, as IT and Fleet declare
// theirs. The sweep and the dashboard's renewal queue read the same setting, so a department that
// widens the window moves both at once.
registerSecuritySettings();
// The module's own numbers on the company-wide screens (docs/12-planning/executive-module-design.md §4).
registerSecurityCompanyFigures();

/**
 * The register's two keys. `viewSensitive` is the national-ID gate (Security Architecture §3):
 * the column is masked for everyone who may open the page, and shown in full only to whoever the
 * company decides may read fourteen digits. It is a separate key rather than a wider `view`
 * precisely so the page can be opened by a clerk who may not.
 */
const employeePermissions = declarePermissions(
  'security',
  'securityEmployee',
  { en: 'security employee records', ar: 'بيانات الموظفين الأمنية' },
  ['view', 'export'],
  [
    {
      action: 'viewSensitive',
      name: {
        en: 'View unmasked national ID in security records',
        ar: 'عرض الرقم القومى كاملًا في بيانات الأمن',
      },
    },
  ],
  'security.employees',
);

/**
 * «رخص السلاح» — four keys, not one (SEC-3).
 *
 * The register is READ by whoever keeps the security file, and a licence is filed, corrected and
 * withdrawn by whoever the company trusts with the weapon register — which may well be a smaller
 * group than the one that may read it. Splitting them is what lets the company make that choice;
 * `view` + a single `manage` would not.
 *
 * No `viewSensitive` here: a weapon licence carries no national ID. The sensitive value on this
 * screen is the HOLDER'S identity, and that is `securityEmployee.viewSensitive`'s to gate.
 */
/**
 * «عهدة السلاح» — the company's weapons and who is holding each one (SEC-7).
 *
 * `handover` IS ITS OWN KEY, and that is the decision worth reading. Correcting a typo in «البيان»
 * and putting a pistol in a man's hand are different acts with different consequences; a company
 * that wants a clerk to keep the register tidy without letting them move weapons has no way to
 * say so if both sit behind `edit`. The same reasoning that split `view` from `manage` on the
 * licence register, applied one level further in.
 *
 * NO `viewSensitive`: a weapon row carries no national ID. The sensitive value on this screen is
 * the HOLDER'S identity, which is `securityEmployee.viewSensitive`'s to gate.
 */
const weaponPermissions = declarePermissions(
  'security',
  'weapon',
  { en: 'weapon custody', ar: 'عهدة السلاح' },
  ['view', 'create', 'edit', 'delete'],
  // A SPECIAL, not a fifth action: `PERMISSION_ACTIONS` is a closed vocabulary (extending it takes
  // an ADR), and «تسليم» is this resource's own verb rather than a new one every module gains.
  // Declared here so it carries a real Arabic name instead of the key echoed back.
  [{ action: 'handover', name: { en: 'Hand over a weapon', ar: 'تسليم واستلام السلاح' } }],
  'security.weapons',
);

const weaponLicensePermissions = declarePermissions(
  'security',
  'weaponLicense',
  { en: 'weapon licences', ar: 'رخص السلاح' },
  ['view', 'create', 'edit', 'delete', 'export'],
  // ITS OWN KEY, and a special rather than a sixth action, for the reason `handover` is one:
  // `PERMISSION_ACTIONS` is a closed vocabulary and extending it takes an ADR. One upload of
  // «بيان كشف السلاح» writes across every branch in the register at once, which is a different
  // amount of authority from correcting one row — the same split HR makes between
  // `employee.importRoster` and `employee.edit`.
  [
    {
      action: 'import',
      name: { en: 'Import the weapon licence sheets', ar: 'استيراد كشوف رخص السلاح' },
    },
  ],
  'security.weapon-licenses',
);

/**
 * The packet's letters — «أوراق ترخيص مزاولة المهنة» (SEC-2a).
 *
 * `view` reads the register of what has been filed; `generate` produces a letter. They are
 * separate because generating one is a request made in the company's name to a police station,
 * and reading what was filed is not — the company may well want the second to be wider than the
 * first.
 *
 * There is no `edit` and no `delete`: a letter that has been printed and filed is a thing that
 * happened, and a register that could be rewritten afterwards would not be a record of it. A
 * mistake is corrected by generating the letter again.
 *
 * NO `viewSensitive` OF ITS OWN. The national ID a letter prints is the same digits
 * `securityEmployee.viewSensitive` already gates, and the generate route demands that key as well
 * (`letter.routes.ts`) rather than declaring a second gate on the same column.
 */
const licenceLetterPermissions = declarePermissions(
  'security',
  'securityLicenceLetter',
  { en: 'professional licence letters', ar: 'أوراق ترخيص مزاولة المهنة' },
  ['view'],
  [
    {
      action: 'generate',
      name: {
        en: 'Generate professional licence letters',
        ar: 'توليد أوراق ترخيص مزاولة المهنة',
      },
    },
  ],
  'security.licence-letters',
);

/**
 * «رخص مزاولة المهنة» — three keys (SEC-2).
 *
 * `view` reads the register; `create` OPENS a cycle for somebody; `edit` moves one along its chain
 * and corrects its dates. Opening is its own key because it is the decision to start extracting a
 * licence for a guard, and the company may want fewer people making it than keeping dates current.
 *
 * No `delete`: a cycle that was filed at a police station is a thing that happened, and the
 * register is how «فين رخصة فلان؟» is answered — including for the attempt that was refused.
 */
const professionalLicencePermissions = declarePermissions(
  'security',
  'professionalLicence',
  { en: 'professional practice licences', ar: 'رخص مزاولة المهنة' },
  ['view', 'create', 'edit', 'export'],
  // Its own key, and SEPARATE FROM THE WEAPON REGISTER'S: the two registers are kept from two sets
  // of sheets and a company may well trust one person with «بيان كشف المزاولة» and another with
  // «بيان كشف السلاح». One key for both would take that choice away, as a single `manage` would
  // have taken away the choice `view` and `edit` leave open here.
  [
    {
      action: 'import',
      name: { en: 'Import the practice licence sheets', ar: 'استيراد كشوف رخص مزاولة المهنة' },
    },
  ],
  'security.professional-licences',
);

/**
 * «مستندات الموظف» — HR's hiring documents, on the security file (SEC-4, design §2.2, D2).
 *
 * TWO ACTIONS AND NO MORE, and the shape is the decision. `view` opens the screen; `upload` files
 * a paper into a slot that is EMPTY. There is deliberately no `replace` and no `delete`: the
 * papers are HR's, HR versions and removes them, and no owner decision authorises a second
 * department overwriting them. «صوّر الناقص» is what this screen is for.
 *
 * No `viewSensitive` either — the screen prints no national ID. It lists paper NAMES and leaves
 * the bytes to the platform's file route, which applies its own rule to them.
 */
const employeeDocumentPermissions = declarePermissions(
  'security',
  'employeeDocument',
  { en: 'employee hiring documents', ar: 'مستندات الموظف' },
  ['view'],
  [
    {
      action: 'upload',
      name: {
        en: 'File a missing hiring document from the security file',
        ar: 'رفع مستند ناقص من الملف الأمنى',
      },
    },
  ],
  'security.attachments',
);

/**
 * «نموذج اقارب طالب الترخيص» — the relatives form (SEC-2b, design §4.1).
 *
 * A GRANT OF ITS OWN, which is §4.1 point 2 and the sharpest permission decision in the module.
 * Every other key here opens facts about people who work for the company. This one opens the
 * national IDs of a guard's brothers, his uncles and his sisters' husbands — people who do not
 * work here, never will, and have no way of asking what is held about them. A clerk who may read
 * a guard's security file has no reason to read that, so `securityEmployee.view` must not be the
 * key that opens it.
 *
 * `viewSensitive` IS A THIRD KEY and not a flavour of `view`: masked is the default here as it is
 * on the employee register (point 3), and the print route demands this key as well, because the
 * sheet carries every number in full.
 *
 * No `delete`. A form is replaced by the next filing and swept six months after the employee
 * leaves (`relatives.retention.ts`); a clerk deleting one by hand would be deleting the record of
 * a licence application that was really made.
 */
const licenceRelativesPermissions = declarePermissions(
  'security',
  'licenceRelatives',
  { en: 'licence applicant relatives form', ar: 'نموذج أقارب طالب الترخيص' },
  ['view', 'edit'],
  [
    {
      action: 'viewSensitive',
      name: {
        en: 'View relatives’ national IDs in full, and print the form',
        ar: 'عرض الأرقام القومية للأقارب كاملة وطباعة النموذج',
      },
    },
  ],
  'security.licence-relatives',
);

/**
 * The gate logs — «حركة الزوار» and «حركة الأجهزة» (SEC-5, design §3.3, §3.4).
 *
 * FOUR KEYS EACH, not one `manage`: the company may well let every guard on every gate write the
 * book while only a supervisor reads a year of it across branches. A gate needs `create`; «من
 * بالداخل الآن» needs `view`; correcting a misheard name needs `edit`; a month's sheet for a
 * meeting needs `export`.
 *
 * TWO RESOURCES AND NOT ONE, because they are two of the owner's sheets and two different jobs.
 * A clerk who logs equipment at a loading bay has no business reading the names of everybody who
 * visited the branch, and a receptionist logging visitors has no business in the equipment book.
 *
 * Nothing sensitive to gate: a visit holds a name a guard was told, and «رفع البطاقة» is a tick
 * (§9 Q4). There is no national ID anywhere in either sheet — which is the whole reason that
 * decision was worth taking.
 */
const visitorVisitPermissions = declarePermissions(
  'security',
  'visitorVisit',
  { en: 'visitor gate log', ar: 'حركة الزوار' },
  ['view', 'create', 'edit', 'export'],
  [],
  'security.visitors',
);

const equipmentMovementPermissions = declarePermissions(
  'security',
  'equipmentMovement',
  { en: 'equipment gate log', ar: 'حركة الأجهزة' },
  ['view', 'create', 'edit', 'export'],
  [],
  'security.equipment',
);

/**
 * «المواقف الأمنية» — the security incident log (SEC-5b, design §3.5, §9 Q2).
 *
 * `create` APART FROM `edit`, and this log has more reason for it than the others: the person who
 * FILES an incident is often a guard on a gate at three in the morning, and the person who moves
 * it to «تحت المراجعة» and closes it with a resolution is a supervisor in daylight. One `manage`
 * would have let every guard close their own incidents, which is the one thing a log of incidents
 * must not allow.
 */
const incidentPermissions = declarePermissions(
  'security',
  'securityIncident',
  { en: 'security incidents', ar: 'المواقف الأمنية' },
  ['view', 'create', 'edit', 'export'],
  [],
  'security.incidents',
);

/**
 * The dashboard and the owner's seven — «التقارير» (SEC-6, design §8).
 *
 * A GRANT OF ITS OWN, and that is the point of it. Every figure on the dashboard is counted out of
 * a register that has its own `view` key, and a report is a number WITHOUT the rows behind it — so
 * a company that wants a branch manager, or the owner himself, to read «كم رخصة سلاح عندنا»
 * without opening the licence register has to be able to say so. Demanding each register's `view`
 * instead would have made the dashboard the widest grant in the module rather than the narrowest.
 *
 * The scope still bites: the service builds ONE selector from this key and hands it to all ten
 * counts, so a branch-scoped holder reads their branch's figures and nothing here widens that.
 *
 * `export` apart from `view` because the seven are printed and taken to a meeting, and a company
 * may well want fewer people walking out of the building with the company's licence totals than
 * reading them on a screen.
 */
const reportPermissions = declarePermissions(
  'security',
  'securityReport',
  { en: 'security reports and dashboard', ar: 'تقارير الأمن ولوحة المتابعة' },
  ['view', 'export'],
  [],
  'security.dashboard',
);

export const securityPermissions: PermissionDef[] = [
  ...employeePermissions,
  ...weaponPermissions,
  ...weaponLicensePermissions,
  ...licenceLetterPermissions,
  ...professionalLicencePermissions,
  ...employeeDocumentPermissions,
  ...licenceRelativesPermissions,
  ...visitorVisitPermissions,
  ...equipmentMovementPermissions,
  ...incidentPermissions,
  ...reportPermissions,
];

export const securityPages: PageDef[] = [
  {
    // First in the module's order: it is the screen somebody opens to find out whether anything
    // needs doing today, and every number on it links to the register it was counted from.
    id: 'security.dashboard',
    moduleId: 'security',
    name: { en: 'Dashboard & reports', ar: 'لوحة المتابعة والتقارير' },
    route: '/security/dashboard',
    sortOrder: 5,
  },
  {
    id: 'security.employees',
    moduleId: 'security',
    name: { en: 'Employee records', ar: 'بيانات الموظفين' },
    route: '/security/employees',
    sortOrder: 10,
  },
  {
    id: 'security.professional-licences',
    moduleId: 'security',
    name: { en: 'Practice licences', ar: 'رخص مزاولة المهنة' },
    route: '/security/professional-licences',
    sortOrder: 15,
  },
  {
    id: 'security.attachments',
    moduleId: 'security',
    name: { en: 'Employee documents', ar: 'مستندات الموظفين' },
    route: '/security/attachments',
    sortOrder: 18,
  },
  {
    id: 'security.licence-relatives',
    moduleId: 'security',
    name: { en: 'Relatives form', ar: 'نموذج الأقارب' },
    route: '/security/licence-relatives',
    sortOrder: 17,
  },
  {
    id: 'security.licence-letters',
    moduleId: 'security',
    name: { en: 'Licence letters', ar: 'أوراق الترخيص' },
    route: '/security/licence-letters',
    sortOrder: 20,
  },
  {
    id: 'security.visitors',
    moduleId: 'security',
    name: { en: 'Visitor log', ar: 'حركة الزوار' },
    route: '/security/visitors',
    sortOrder: 40,
  },
  {
    id: 'security.equipment',
    moduleId: 'security',
    name: { en: 'Equipment log', ar: 'حركة الأجهزة' },
    route: '/security/equipment',
    sortOrder: 45,
  },
  {
    id: 'security.incidents',
    moduleId: 'security',
    name: { en: 'Security incidents', ar: 'المواقف الأمنية' },
    route: '/security/incidents',
    sortOrder: 50,
  },
  {
    id: 'security.weapon-licenses',
    moduleId: 'security',
    name: { en: 'Weapon licences', ar: 'رخص السلاح' },
    route: '/security/weapon-licenses',
    sortOrder: 30,
  },
  {
    id: 'security.weapons',
    moduleId: 'security',
    name: { en: 'Weapon custody', ar: 'عهدة السلاح' },
    route: '/security/weapons',
    // Immediately after «رخص السلاح»: the licence says a man may carry one, this says which one
    // he was given, and the two are read together.
    sortOrder: 31,
  },
];

export const securityModule: ModuleManifest = {
  id: 'security',
  name: { en: 'Security Administration', ar: 'إدارة الأمن' },
  version: '0.5.0',
  requiresPlatform: '^2.2',
  permissions: securityPermissions,
  pages: securityPages,
  routes: [
    { prefix: '/security/employees', router: buildSecurityEmployeesRouter() },
    {
      prefix: '/security/employee-documents',
      router: buildSecurityEmployeeDocumentsRouter(),
    },
    { prefix: '/security/licence-letters', router: buildSecurityLicenceLettersRouter() },
    {
      prefix: '/security/licence-relatives',
      router: buildSecurityLicenceRelativesRouter(),
    },
    {
      prefix: '/security/professional-licences',
      router: buildSecurityProfessionalLicencesRouter(),
    },
    { prefix: '/security/weapon-licenses', router: buildSecurityWeaponLicensesRouter() },
    { prefix: '/security/weapons', router: buildSecurityWeaponsRouter() },
    { prefix: '/security/reports', router: buildSecurityReportsRouter() },
    { prefix: '/security/incidents', router: buildSecurityIncidentsRouter() },
    { prefix: '/security/visitor-visits', router: buildSecurityVisitorVisitsRouter() },
    {
      prefix: '/security/equipment-movements',
      router: buildSecurityEquipmentMovementsRouter(),
    },
  ],
  collections: [
    'security_counters',
    'security_equipment_movements',
    'security_incidents',
    'security_licence_letters',
    'security_licence_relatives',
    'security_professional_licenses',
    // Bookkeeping, not business data: what the expiry sweep has already announced (SEC-6).
    'security_sweep_marks',
    'security_visitor_visits',
    'security_weapon_licenses',
  ],
  scheduledTasks: [
    {
      /**
       * The relatives form's retention, run (design §4.1 point 4, D7).
       *
       * «A retention rule nobody runs is a sentence in a document» — so it runs. Daily and not
       * hourly: the rule is measured in months, and a form going six months and two hours past its
       * purpose is not the failure this guards against. 03:10 Cairo, when nothing else is reading
       * this collection.
       *
       * The other two halves of the rule need no clock: a renewal's filing OVERWRITES (the unique
       * index on the model), and a form lives exactly as long as the cycle it was filed for. What
       * is left is the one rule that depends on a date, which is the one below.
       */
      key: 'security.relativesRetention',
      description: 'Delete a relatives form six months after its employee left (design §4.1)',
      cron: '10 1 * * *',
      ownerService: 'security',
      // The sweep logs its own counts; the declaration's handler answers nothing, as the platform's
      // scheduled tasks do.
      handler: async () => {
        await sweepExpiredRelativesForms();
      },
    },
    {
      /**
       * The visitor log's year (design §3.3; owner's §9 Q7).
       *
       * The only collection in this module that grows without bound AND carries the name of
       * somebody who does not work here. Daily, at a quiet hour, in bounded batches — the first
       * run after a legacy import may face every row at once, and the rows are a day apart in age
       * so the order they go in does not matter.
       *
       * The EQUIPMENT log is deliberately not swept: «تحت الإصلاح» is read off the open movements
       * (§9 Q5), so deleting old ones would make a machine that left last year vanish from the one
       * report the log feeds. `gate-log.retention.ts` says so where somebody would look for it.
       */
      key: 'security.visitorLogRetention',
      description: 'Delete visitor gate-log rows a year after the visit (design §3.3)',
      cron: '40 1 * * *',
      ownerService: 'security',
      handler: async () => {
        await sweepExpiredVisitorVisits();
      },
    },
    {
      /**
       * The licence warning windows, run (SEC-6, design §5.3).
       *
       * «A scheduled sweep, the same shape as IT's `expirySweep`» — and the reason it is a sweep
       * rather than a figure on a screen is that a licence nobody opened the dashboard to look at
       * still expires. The dashboard counts the same window at read time; this is what pushes it
       * at somebody.
       *
       * DAILY, and the window is measured in months: a licence noticed a few hours into its
       * sixtieth day is noticed in time. 01:55 Cairo, after this module's two retention sweeps and
       * in the same quiet band, so the three of them never contend for the same collections.
       *
       * NOTHING AUTO-RENEWS (§5.3). The sweep announces; a clerk opens the register and files the
       * renewal, which is the only place a date may change.
       */
      key: 'security.licenceExpiry',
      description: 'Announce weapon and practising licences inside their warning window (§5.3)',
      cron: '55 1 * * *',
      ownerService: 'security',
      handler: async () => {
        await sweepExpiringSecurityLicences();
      },
    },
  ],
  eventSubscriptions: [
    {
      // §5.1 — «بعد تعيين الموظف على طول». The security file opens itself: an empty licence cycle
      // in `notStarted`, and nothing else. No weapon licence is assumed, because most employees
      // have none. Event-driven, with no HR import (the Fleet and IT precedent), and the handler
      // never throws — an employee must not fail to be created because this module could not open
      // a folder for them.
      event: 'hr.employee.created',
      handlerId: 'security.openLicenceFileOnHire',
      handler: async (envelope) => {
        const payload = envelope.payload as { employeeId?: string };
        if (typeof payload.employeeId === 'string') {
          await securityProfessionalLicenceService.openOnHire(payload.employeeId);
        }
      },
    },
  ],
};
