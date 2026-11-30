// Security Administration module manifest — «إدارة الأمن»
// (docs/12-planning/security-module-design.md).
//
// The department that extracts the guards' professional-practice and weapon licences, keeps their
// papers, and logs what passes the gate. Delivered in slices, exactly as HR, Fleet and IT were;
// this manifest grows with each one rather than being replaced.
//
// SEC-1 is the head of the security file and nothing else: «بيانات الموظف الرئيسية», read whole
// from the platform directory. The module OWNS NO COLLECTION YET — the `collections` array is
// deliberately empty, and that is the honest statement of this slice. SEC-2 adds the
// professional licences, SEC-3 the weapon licences, SEC-4 the attachments screen, SEC-5 the gate
// logs, SEC-6 the dashboard and the seven reports the owner's sheet names.
import { declarePermissions, type PageDef, type PermissionDef } from '@ecms/contracts';
import { type ModuleManifest } from '../../platform/kernel/module-registry';
import { buildSecurityEmployeesRouter } from './employees';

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
        ar: 'عرض الرقم القومى كاملًا فى بيانات الأمن',
      },
    },
  ],
  'security.employees',
);

export const securityPermissions: PermissionDef[] = [...employeePermissions];

export const securityPages: PageDef[] = [
  {
    id: 'security.employees',
    moduleId: 'security',
    name: { en: 'Employee records', ar: 'بيانات الموظفين' },
    route: '/security/employees',
    sortOrder: 10,
  },
];

export const securityModule: ModuleManifest = {
  id: 'security',
  name: { en: 'Security Administration', ar: 'إدارة الأمن' },
  version: '0.1.0',
  requiresPlatform: '^2.2',
  permissions: securityPermissions,
  pages: securityPages,
  routes: [{ prefix: '/security/employees', router: buildSecurityEmployeesRouter() }],
  // Empty on purpose — see the header. SEC-2 is the first slice that owns data.
  collections: [],
  eventSubscriptions: [],
};
