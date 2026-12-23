// The company org chart (P-ORG-3). See docs/12-planning/org-chart-design.md.
export { buildOrgChartRouter } from './org-chart.routes';
export { orgChartService, placeLabels } from './org-chart.service';
// What HR works the reporting lines out from (P-ORG-4, `modules/hr/reporting-lines`).
export { loadOrgChart } from './org-chart.load';
export { boxesOf, indexOrgChart, placementEntries, type ChartInput } from './org-chart.groups';
export { judgeReportingLine, orgChartReporting, withLine } from './org-chart.reporting';
export { setChartGuard, type ChartChange } from './org-chart.guard';
