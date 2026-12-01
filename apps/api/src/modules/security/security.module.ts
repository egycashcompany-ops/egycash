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
// Still to come: SEC-2 the licence entity and its five states, SEC-4 the attachments screen,
// SEC-5 the gate logs, SEC-6 the dashboard and the seven reports the owner's sheet names.
import { declarePermissions, type PageDef, type PermissionDef } from '@ecms/contracts';
import { type ModuleManifest } from '../../platform/kernel/module-registry';
import { buildSecurityEmployeesRouter } from './employees';
import { buildSecurityLicenceLettersRouter } from './licence-letters';
import { buildSecurityWeaponLicensesRouter, registerWeaponLicenceSeam } from './weapon-licenses';

// ADR-042 consequence 2 — registered at module load, as HR registers its directory seams, so a
// contract generated before anybody opens a Security screen still prints the authoritative expiry.
registerWeaponLicenceSeam();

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
const weaponLicensePermissions = declarePermissions(
  'security',
  'weaponLicense',
  { en: 'weapon licences', ar: 'رخص السلاح' },
  ['view', 'create', 'edit', 'delete', 'export'],
  [],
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

export const securityPermissions: PermissionDef[] = [
  ...employeePermissions,
  ...weaponLicensePermissions,
  ...licenceLetterPermissions,
];

export const securityPages: PageDef[] = [
  {
    id: 'security.employees',
    moduleId: 'security',
    name: { en: 'Employee records', ar: 'بيانات الموظفين' },
    route: '/security/employees',
    sortOrder: 10,
  },
  {
    id: 'security.licence-letters',
    moduleId: 'security',
    name: { en: 'Licence letters', ar: 'أوراق الترخيص' },
    route: '/security/licence-letters',
    sortOrder: 20,
  },
  {
    id: 'security.weapon-licenses',
    moduleId: 'security',
    name: { en: 'Weapon licences', ar: 'رخص السلاح' },
    route: '/security/weapon-licenses',
    sortOrder: 30,
  },
];

export const securityModule: ModuleManifest = {
  id: 'security',
  name: { en: 'Security Administration', ar: 'إدارة الأمن' },
  version: '0.3.0',
  requiresPlatform: '^2.2',
  permissions: securityPermissions,
  pages: securityPages,
  routes: [
    { prefix: '/security/employees', router: buildSecurityEmployeesRouter() },
    { prefix: '/security/licence-letters', router: buildSecurityLicenceLettersRouter() },
    { prefix: '/security/weapon-licenses', router: buildSecurityWeaponLicensesRouter() },
  ],
  collections: ['security_licence_letters', 'security_weapon_licenses'],
  eventSubscriptions: [],
};
