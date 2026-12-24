// Reporting lines (P-ORG-4, ADR-047). See docs/12-planning/reporting-lines-design.md.
export { buildReportingLinesRouter } from './reporting-lines.routes';
export { registerReportingGuard } from './self-appointment';
export { registerHrReportingSettings } from './reporting.settings';
export {
  loadManagerFinder,
  loadReporting,
  loadReportingRoutes,
  managersToTell,
  type ManagerFinder,
  type ReportingReading,
  type ReportingRoutes,
} from './request-routes';
export { reportingLinesService } from './reporting-lines.service';
export { managerMovesService, type ReportsToSettle } from './manager-moves.service';
export { returningReportsService } from './returning-reports.service';
export { type EmployeePlace, type ReportingCompany } from './reporting-snapshot';
export { namingPeople } from './reporting-people';
export { type ReportingPerson } from './reporting-tree';
export { type ReportsChoice } from './reports-decision';
