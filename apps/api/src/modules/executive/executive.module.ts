// Executive module manifest — «الإدارة العليا»: the general manager's and the secretariat's screens
// (docs/12-planning/executive-module-design.md).
//
// It owns two registers, the appointments and the follow-ups, and the notes written beside a
// waiting request. Every other thing it shows belongs to another module and is asked for: the
// figures through `platform/company-figures`, the waiting requests through the approvals' desks.
//
// Three permission groups: `executiveOverview` (the figures; `viewMoney` for what the vaults hold),
// `executiveDecision` (the waiting requests; deciding one takes the request's own grant as well)
// and `executiveDiary` (the two registers). Every key counts at organization scope only.
import { declarePermissions, type PageDef, type PermissionDef } from '@ecms/contracts';
import { type ModuleManifest } from '../../platform/kernel/module-registry';
import { buildExecutiveAppointmentsRouter } from './appointments/appointment.routes';
import { buildExecutiveDecisionsRouter } from './decisions/decision.routes';
import { buildExecutiveDiarySummaryRouter } from './diary-summary.routes';
import { seedExecutive } from './executive.seed';
import { buildExecutiveFiguresRouter } from './figures/figures.routes';
import { buildExecutiveFollowUpsRouter } from './follow-ups/follow-up.routes';

const overviewPermissions = declarePermissions(
  'executive',
  'executiveOverview',
  { en: 'the company overview', ar: 'النظرة العامة على الشركة' },
  ['view'],
  [
    {
      action: 'viewMoney',
      name: {
        en: 'See what the vaults hold: amounts and gold weights',
        ar: 'الاطلاع على أرصدة الخزائن: المبالغ وأوزان الذهب',
      },
    },
  ],
  'executive.overview',
);

const decisionPermissions = declarePermissions(
  'executive',
  'executiveDecision',
  { en: 'requests awaiting a decision', ar: 'الطلبات بانتظار القرار' },
  ['view'],
  [
    {
      action: 'note',
      name: {
        en: 'Write a note to whoever decides a request',
        ar: 'كتابة ملاحظة لصاحب القرار على الطلب',
      },
    },
  ],
  'executive.decisions',
);

const diaryPermissions = declarePermissions(
  'executive',
  'executiveDiary',
  { en: 'appointments and follow-ups', ar: 'المواعيد والمتابعات' },
  ['view', 'create', 'edit', 'delete'],
  [],
  'executive.follow-ups',
);

export const executivePermissions: PermissionDef[] = [
  ...overviewPermissions,
  ...decisionPermissions,
  ...diaryPermissions,
];

// «الفروع», «الإدارات» and «الموجز اليومي» are views of the overview's own figures and open on its
// key; they are screens in the navigation, not pages with keys of their own.
export const executivePages: PageDef[] = [
  {
    id: 'executive.overview',
    moduleId: 'executive',
    name: { en: 'Company overview', ar: 'نظرة عامة على الشركة' },
    route: '/executive',
    sortOrder: 10,
  },
  {
    id: 'executive.decisions',
    moduleId: 'executive',
    name: { en: 'Awaiting decision', ar: 'بانتظار القرار' },
    route: '/executive/decisions',
    sortOrder: 20,
  },
  {
    id: 'executive.follow-ups',
    moduleId: 'executive',
    name: { en: 'Appointments and follow-ups', ar: 'المواعيد والمتابعات' },
    route: '/executive/follow-ups',
    sortOrder: 30,
  },
];

export const executiveModule: ModuleManifest = {
  id: 'executive',
  name: { en: 'Senior management', ar: 'الإدارة العليا' },
  version: '0.1.0',
  requiresPlatform: '^2.2',
  permissions: executivePermissions,
  pages: executivePages,
  orgWideScreens: [
    '/executive',
    '/executive/branches',
    '/executive/departments',
    '/executive/decisions',
    '/executive/follow-ups',
    '/executive/brief',
  ],
  routes: [
    { prefix: '/executive/figures', router: buildExecutiveFiguresRouter() },
    { prefix: '/executive/decisions', router: buildExecutiveDecisionsRouter() },
    { prefix: '/executive/appointments', router: buildExecutiveAppointmentsRouter() },
    { prefix: '/executive/follow-ups', router: buildExecutiveFollowUpsRouter() },
    { prefix: '/executive/diary-summary', router: buildExecutiveDiarySummaryRouter() },
  ],
  collections: ['executive_appointments', 'executive_follow_ups', 'executive_decision_notes'],
  eventSubscriptions: [],
  seed: seedExecutive,
};
