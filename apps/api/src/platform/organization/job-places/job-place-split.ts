// The one-time division of the chart into two structures (org-chart design §12).
//
// «المهندسين (المقر الرئيسي) ليه هيكل .. وباقى الأفرع ليهم هيكل مختلف … وراجع أنت المسميات اللى فى الأفرع ودى
// بس اللى تبقي موجوده فى الأفرع». Until now a job had one place in a department for the whole company.
// Each place goes where its holders work: the head office's structure, the branches', or, where both
// have the job, a place in each. One nobody holds stays with the head office, so the branches start
// with the jobs they have and no others.
//
// ONCE: the transaction that divides the chart leaves a mark, and with the mark there it never runs
// again. A place removed or added by hand later stays as somebody left it. So does one put in the head
// office's structure before the first run that succeeds, and the branches' place of the same job.
//
// THE LINES GO WITH THEM. A place that becomes two gives each its line, and a line names the job above
// in its own structure where that job is in both. The head office is one branch, so the exception a
// line made for it becomes the line there, and the exceptions for other branches stay with theirs.
import { Types } from 'mongoose';
import {
  structureOfBranch,
  superiorPlacesOf,
  type OrgStructure,
  type ReportingLine,
} from '@ecms/contracts';
import { unitOfWork } from '../../kernel/unit-of-work';
import { auditService, type AuditEntry } from '../../audit';
import {
  indexOrgChart,
  placementEntries,
  structuresHeldIn,
  type ChartIndex,
  type ChartInput,
  type ChartPlace,
  type ChartRow,
} from '../org-chart/org-chart.groups';
import { loadOrgChart } from '../org-chart/org-chart.load';
import { labelPlaces } from '../org-chart/job-place-plan';
import { lockJobPlaces, markStructuresDivided, structuresDivided } from './job-place-lock';
import { type HeldUnit } from './job-place-fill';
import { JobPlaceModel, storedTargets, type JobPlaceReportingSub } from './job-place.model';

export interface DividedPlace {
  place: ChartPlace;
  /** The structure the stored row is in from now on. */
  structure: OrgStructure;
  line: ChartPlace['reporting'];
  /** Its second row, in the branches' structure, when both have the job. */
  copy: { id: string; line: ChartPlace['reporting'] } | null;
}

/**
 * Where each place goes, and what its line says there. Pure; `newId` names the second rows. A place
 * already divided is not in the answer.
 */
export const divideStructures = (
  chart: ChartInput,
  index: ChartIndex,
  holders: readonly HeldUnit[],
  newId: () => string,
): DividedPlace[] => {
  const { headOfficeBranchId } = chart;
  const at = (jobTitleId: string, department: string, section: string | null): string =>
    `${jobTitleId}|${department}|${section ?? ''}`.toLowerCase();
  const entriesOf = placementEntries(index);
  const heldIn = new Map<string, Set<OrgStructure>>();
  for (const held of holders) {
    const entries = entriesOf(held.departmentId, held.sectionId);
    if (entries === null) continue;
    const key = at(held.jobTitleId, entries.departmentCatalogId, entries.sectionCatalogId);
    const structures = heldIn.get(key) ?? new Set<OrgStructure>();
    const working = structureOfBranch(held.branchId, headOfficeBranchId);
    for (const structure of structuresHeldIn(index, entries, working)) structures.add(structure);
    heldIn.set(key, structures);
  }

  const keyOf = (place: ChartPlace): string =>
    at(place.jobTitleId, place.departmentCatalogId, place.sectionCatalogId);
  /** Has the head office this department, or section? Where it is stopped everywhere, had it? */
  const isAtHeadOffice = (place: ChartPlace): boolean => {
    const unit =
      place.sectionCatalogId === null
        ? index.departmentByEntry.get(place.departmentCatalogId)
        : index.sectionByEntry.get(place.sectionCatalogId)?.section;
    const rows: readonly ChartRow[] = unit?.rows ?? [];
    const running = rows.filter((row) => row.status === 'active');
    const there = running.length > 0 ? running : rows;
    return there.length === 0 || there.some((row) => row.branchId === headOfficeBranchId);
  };
  const inHeadOfficeAlready = new Set(
    chart.places.filter((place) => place.structure === 'headOffice').map(keyOf),
  );

  const undivided = chart.places.filter((place) => !inHeadOfficeAlready.has(keyOf(place)));
  const divided = undivided.map((place) => {
    const held = heldIn.get(keyOf(place)) ?? new Set<OrgStructure>();
    const inBranches = held.has('branches');
    // Nobody holds it: the head office's, unless its department or section is only in the branches.
    const inHeadOffice = held.has('headOffice') || (!inBranches && isAtHeadOffice(place));
    return {
      place,
      structure: (inHeadOffice ? 'headOffice' : 'branches') as OrgStructure,
      copyId: inHeadOffice && inBranches ? newId() : null,
    };
  });

  const copies = new Map(divided.map(({ place, copyId }) => [place.id, copyId]));
  /** The same job in the branches where it has a second row; else the one row it has. */
  const inBranchesToo = (ids: readonly string[]): string[] => ids.map((id) => copies.get(id) ?? id);
  const branchesLine = (line: ChartPlace['reporting']): ChartPlace['reporting'] =>
    line && {
      ...line,
      toPlaceIds: inBranchesToo(line.toPlaceIds),
      exceptions: line.exceptions
        .filter((exception) => exception.branchId !== headOfficeBranchId)
        .map((exception) => ({ ...exception, toPlaceIds: inBranchesToo(exception.toPlaceIds) })),
    };
  const headOfficeLine = (line: ChartPlace['reporting']): ChartPlace['reporting'] =>
    line && { ...line, toPlaceIds: superiorPlacesOf(line, headOfficeBranchId), exceptions: [] };

  return divided.map(({ place, structure, copyId }) => ({
    place,
    structure,
    line: (structure === 'headOffice' ? headOfficeLine : branchesLine)(place.reporting),
    copy: copyId === null ? null : { id: copyId, line: branchesLine(place.reporting) },
  }));
};

const storedLine = (
  line: (ReportingLine & { version: number }) | null,
): JobPlaceReportingSub | null =>
  line && {
    ...storedTargets(line.toPlaceIds),
    isTop: line.isTop,
    exceptions: line.exceptions.map((exception) => ({
      branchId: new Types.ObjectId(exception.branchId),
      ...storedTargets(exception.toPlaceIds),
    })),
    version: line.version,
  };

export interface SplitResult {
  headOffice: number;
  branches: number;
}

/** Null when there is nothing to divide: no head office yet, or it was done before. */
export const splitJobPlaces = async (
  readHolders: () => Promise<HeldUnit[]>,
): Promise<SplitResult | null> => {
  // Every start after the first ends here, before anybody's file is read.
  if (await structuresDivided()) return null;
  if ((await loadOrgChart()).headOfficeBranchId === null) return null;

  const holders = await readHolders();
  const outcome = await unitOfWork(async (session) => {
    // The lock first: of two processes starting together the second waits here, and finds it done.
    await lockJobPlaces(session);
    if (await structuresDivided(session)) return null;
    await markStructuresDivided(session);
    const chart = await loadOrgChart({ session });
    const divided = divideStructures(chart, indexOrgChart(chart), holders, () =>
      String(new Types.ObjectId()),
    );
    // A new company: whatever is placed from now on says which structure it is in.
    if (divided.length === 0) return null;
    await JobPlaceModel.bulkWrite(
      divided.map(({ place, structure, line }) => ({
        updateOne: {
          filter: { _id: new Types.ObjectId(place.id), isDeleted: false },
          update: { $set: { structure, reporting: storedLine(line) } },
        },
      })),
      { session, ordered: true },
    );
    const second = divided.flatMap(({ place, copy }) =>
      copy === null
        ? []
        : [
            {
              _id: new Types.ObjectId(copy.id),
              jobTitleId: new Types.ObjectId(place.jobTitleId),
              structure: 'branches' as const,
              departmentCatalogId: new Types.ObjectId(place.departmentCatalogId),
              sectionCatalogId:
                place.sectionCatalogId === null ? null : new Types.ObjectId(place.sectionCatalogId),
              position: place.position,
              reporting: storedLine(copy.line),
              createdBy: null,
              updatedBy: null,
            },
          ],
    );
    if (second.length > 0) await JobPlaceModel.create(second, { session, ordered: true });

    const placesOf = (jobTitleId: string): { before: ChartPlace[]; after: ChartPlace[] } => {
      const own = divided.filter(({ place }) => place.jobTitleId === jobTitleId);
      return {
        before: own.map(({ place }) => place),
        after: own.flatMap(({ place, structure, copy }) => [
          { ...place, structure },
          ...(copy === null ? [] : [{ ...place, structure: 'branches' as const }]),
        ]),
      };
    };
    const audits = [...new Set(divided.map(({ place }) => place.jobTitleId))].map(
      (jobTitleId): AuditEntry => {
        const { before, after } = placesOf(jobTitleId);
        return {
          entityRef: { moduleId: 'platform', entityType: 'jobTitle', entityId: jobTitleId },
          action: 'update',
          changes: [
            {
              field: 'places',
              // Named as they were: with one structure there was nothing to say.
              old: labelPlaces(before, { ...chart, headOfficeBranchId: null }),
              new: labelPlaces(after, chart),
            },
          ],
          actor: { userId: null, ip: null, userAgent: null },
        };
      },
    );
    const headOffice = divided.filter(({ structure }) => structure === 'headOffice').length;
    return {
      result: { headOffice, branches: divided.length - headOffice + second.length },
      audits,
    };
  });
  if (outcome === null) return null;
  await auditService.recordMany(outcome.audits);
  return outcome.result;
};
