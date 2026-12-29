// Public surface of the organization service + composition wiring between the
// unit sub-features (delete guards walk down the fixed hierarchy, Review R12).
import { branchService } from './branches';
import { departmentService, departmentRepository } from './departments';
import { sectionRepository, sectionService } from './sections';
import { linkNewDepartmentRow, linkNewSectionRow } from './org-chart/org-chart.link-new';
import { departmentCatalogService } from './department-catalog';
import { sectionCatalogService } from './section-catalog';
import { jobPlaceRepository } from './job-places/job-place.repository';

branchService.setHooks({
  hasChildren: (branchId) => departmentRepository.existsUnderBranch(branchId),
});
departmentService.setHooks({
  hasChildren: (departmentId) => sectionRepository.existsUnderDepartment(departmentId),
  // P-ORG-3 §5.6 (D-ORG3-5): a new row is linked to the company list when it is created.
  afterCreate: linkNewDepartmentRow,
});
sectionService.setHooks({ afterCreate: linkNewSectionRow });

// The catalogs reach DOWN to the units that declare them — a delete guard and a rename fan-out —
// exactly as the hierarchy's own guards do, and wired here for the same reason: neither feature may
// import the other without closing a cycle between them (P-ORG-2).
departmentCatalogService.setHooks({
  hasDependents: (catalogId) => departmentRepository.existsWithCatalog(catalogId),
  hasPlaces: (catalogId) => jobPlaceRepository.citesEntry(catalogId),
  renameLinked: (catalogId, name, by) => departmentRepository.renameByCatalog(catalogId, name, by),
});
sectionCatalogService.setHooks({
  hasDependents: (catalogId) => sectionRepository.existsWithCatalog(catalogId),
  hasPlaces: (catalogId) => jobPlaceRepository.citesEntry(catalogId),
  renameLinked: (catalogId, name, by) => sectionRepository.renameByCatalog(catalogId, name, by),
});

export { organizationService } from './organization.service';
export { buildOrganizationRouter } from './organization.routes';
export {
  branchService,
  toBranchDto,
  buildBranchesRouter,
  branchRepository,
  markHeadOffice,
  type BranchDoc,
} from './branches';
export {
  departmentService,
  toDepartmentDto,
  buildDepartmentsRouter,
  departmentRepository,
  DepartmentModel,
  type DepartmentDoc,
} from './departments';
export {
  sectionService,
  toSectionDto,
  buildSectionsRouter,
  sectionRepository,
  SectionModel,
  type SectionDoc,
} from './sections';
export {
  jobTitleService,
  jobTitleRepository,
  buildJobTitlesRouter,
  type JobTitleDoc,
} from './job-titles';
export {
  costCenterService,
  buildCostCentersRouter,
  costCenterRepository,
  type CostCenterDoc,
} from './cost-centers';
export {
  departmentCatalogService,
  toDepartmentCatalogDto,
  buildDepartmentCatalogRouter,
  departmentCatalogRepository,
  DepartmentCatalogModel,
  type DepartmentCatalogDoc,
} from './department-catalog';
export {
  sectionCatalogService,
  toSectionCatalogDto,
  buildSectionCatalogRouter,
  sectionCatalogRepository,
  SectionCatalogModel,
  type SectionCatalogDoc,
} from './section-catalog';
export { effectiveManagerId } from './shared/org-unit';
export { nextFreeCode, nextFreeCodes } from './shared/next-free-code';
export { sectionRowFields } from './sections/section-row';
export {
  buildOrgChartRouter,
  orgChartService,
  loadOrgChart,
  boxesOf,
  indexOrgChart,
  placementEntries,
  judgeReportingLine,
  orgChartReporting,
  setChartGuard,
  withLine,
  type ChartChange,
  type ChartInput,
} from './org-chart';
export {
  JobPlaceModel,
  JobPlaceFillModel,
  migrateJobPlaceIndexes,
  fillJobPlacesFromHolders,
  splitJobPlaces,
  type HeldUnit,
} from './job-places';
