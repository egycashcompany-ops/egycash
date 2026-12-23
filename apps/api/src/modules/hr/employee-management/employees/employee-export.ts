// «إمكانية استخراج البيانات Excel» (the owner, 2026-12-23) — the employees list as a workbook.
//
// The rows here, the file in the browser: apps/web writes every workbook with the shared
// `xlsx-writer`, so this answers JSON and the screen lays it out (`employees-excel.ts`).
//
// ITS OWN KEY, `employee.export`. The national ID leaves whole, for everybody the filters match, in
// one request: a different amount of authority from reading the list, where it is masked. So each
// export writes one audit row — who, when, how many people — and never the numbers themselves.
//
// EVERY MATCH, OR A REFUSAL. The list's own read is clamped to a page of 100; this one is not, and
// past `EMPLOYEE_EXPORT_MAX_ROWS` it refuses instead of handing over a file that is quietly short.
import {
  EMPLOYEE_EXPORT_MAX_ROWS,
  cairoYmd,
  ymdOf,
  type EmployeeExportRowDto,
  type EmployeePlacementDto,
  type EmployeePlacementUnitDto,
  type EmployeesExportDto,
  type ExportEmployeesQuery,
  type LocalizedString,
} from '@ecms/contracts';
import { auditService } from '../../../../platform/audit';
import { BusinessRuleError } from '../../../../shared/errors';
import { type AuthContext, type ScopeSelector } from '../../../../shared/types';
import { type EmployeeDoc } from './employee.model';
import { resolvePlacements } from './employee-placement';
import { employeeService } from './employee.service';

const nameOf = (unit: EmployeePlacementUnitDto | null): LocalizedString | null =>
  unit === null ? null : { ar: unit.name.ar, en: unit.name.en };

export const toEmployeeExportRowDto = (
  doc: EmployeeDoc,
  placement: EmployeePlacementDto,
): EmployeeExportRowDto => {
  const p = doc.personal;
  const address = p.currentAddress ?? p.officialAddress;
  return {
    code: doc.code,
    fullNameAr: p.fullNameAr,
    branch: nameOf(placement.branch),
    operatingBranch: nameOf(placement.operatingBranch),
    department: nameOf(placement.department),
    section: nameOf(placement.section),
    jobTitle: nameOf(placement.jobTitle),
    // The Cairo day, which is the one the list shows: a direct registration keeps the hour too.
    hiredAt: cairoYmd(doc.hiredAt),
    status: doc.status,
    origin: doc.origin,
    nationalId: p.nationalId,
    primaryPhone: p.contact.primaryPhone,
    address: address == null ? null : { ...address },
    gender: p.gender,
    birthDate: p.birthDate == null ? null : ymdOf(p.birthDate),
    maritalStatus: p.maritalStatus,
    educationLevel: p.education?.level ?? null,
    militaryStatus: p.military?.status ?? null,
  };
};

/** The list's sorts, over rows that already stand in code order, which settles every tie. */
const SORT_VALUE: Record<string, (doc: EmployeeDoc) => number> = {
  hiredAt: (doc) => doc.hiredAt.getTime(),
  createdAt: (doc) => doc.createdAt.getTime(),
  'idCard.receivedCount': (doc) => doc.idCard?.receivedCount ?? 0,
};

export const sortForExport = (
  inCodeOrder: readonly EmployeeDoc[],
  sortBy: string | undefined,
  sortDir: 'asc' | 'desc',
): EmployeeDoc[] => {
  const sign = sortDir === 'asc' ? 1 : -1;
  if (sortBy === 'code') return sign === 1 ? [...inCodeOrder] : [...inCodeOrder].reverse();
  const value = SORT_VALUE[sortBy ?? 'createdAt'] ?? SORT_VALUE['createdAt'];
  if (value === undefined) return [...inCodeOrder];
  return [...inCodeOrder].sort((a, b) => sign * (value(a) - value(b)));
};

export const exportEmployeeRows = async (
  ctx: AuthContext,
  query: ExportEmployeesQuery,
  scope: ScopeSelector,
): Promise<EmployeesExportDto> => {
  // One past the most, so a register of exactly the most is still handed over.
  const found = await employeeService.listAllForExport(query, EMPLOYEE_EXPORT_MAX_ROWS + 1, scope);
  if (found.length > EMPLOYEE_EXPORT_MAX_ROWS) {
    throw new BusinessRuleError(
      `The export holds at most ${String(EMPLOYEE_EXPORT_MAX_ROWS)} employees — narrow the filters`,
    );
  }
  const docs = sortForExport(found, query.sortBy, query.sortDir);
  const placement = await resolvePlacements(docs);
  const rows = docs.map((doc) => toEmployeeExportRowDto(doc, placement.for(doc)));
  await auditService.record({
    entityRef: { moduleId: 'hr', entityType: 'employeeExport', entityId: ctx.userId },
    action: 'export',
    changes: [
      { field: 'rowCount', old: null, new: rows.length },
      { field: 'unmasked', old: null, new: true },
    ],
  });
  return { rows };
};
