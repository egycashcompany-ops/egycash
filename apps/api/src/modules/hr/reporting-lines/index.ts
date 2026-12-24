// Reporting lines (P-ORG-4, ADR-047). See docs/12-planning/reporting-lines-design.md.
export { buildReportingLinesRouter } from './reporting-lines.routes';
export { registerReportingGuard } from './self-appointment';
export { registerHrReportingSettings } from './reporting.settings';
export {
  loadManagerFinder,
  loadReportingRoutes,
  managersToTell,
  type ManagerFinder,
  type ReportingRoutes,
} from './request-routes';
export { reportingLinesService } from './reporting-lines.service';
export { managerMovesService, type ReportsToSettle } from './manager-moves.service';
export { type EmployeePlace } from './reporting-snapshot';
export { type ReportsChoice } from './reports-decision';
