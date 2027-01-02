// Where a document's creator works (design §7.5): the department copy their employee is placed in,
// and the branch that copy lies in. A purchase request is filed on that copy, an RFQ on its branch
// (P3.2), and a purchase order on both (P4.4), so the read is written once here and the three creates
// share it. An RFQ and an order word their own refusal; a request's is worded here, and the document
// hands in its name (P6.0).
import { ErrorCodes, type AdministrationPersonStatus, type LocalizedString } from '@ecms/contracts';
import { Types } from 'mongoose';
import { type DirectoryEmployee } from '../../../platform/directory';
import { branchRepository, departmentRepository } from '../../../platform/organization';
import { AppError } from '../../../shared/errors';
import { administrationPeopleService } from './people.service';

/** What a create reads of its caller: their employee, and that employee's department copy. */
export interface PlacementFacts {
  /** The directory's answer for the caller's login, or null when it names nobody. */
  employee: { status: AdministrationPersonStatus; branchId: string | null } | null;
  /**
   * The employee's department copy as the organization holds it, or null when the employee has
   * none or names one no longer on file — either way, no department to file a document on. `open`
   * is false when the copy is closed, or the branch it lies in is (the owner's answer of
   * 2026-11-29): a closed unit takes no new document, while one filed before it closed carries on.
   */
  department: { branchId: string; open: boolean } | null;
}

/** Why the caller has no place to file a document on. */
export type PlacementProblem = 'noEmployee' | 'unplaced' | 'exited' | 'placementMismatch';

/**
 * Whether these facts give a document its place (P2 plan §4.2), or why not. In order: a login that
 * names no employee; an employee with no branch or no department, or only a closed one; an employee
 * who has left — a backstop, since HR's exit suspends the login; and an employee whose branch is
 * not the one their department copy lies in, where HR's record disagrees with itself and either
 * filing would be a guess.
 */
export const placementProblem = ({
  employee,
  department,
}: PlacementFacts): PlacementProblem | null => {
  if (employee === null) return 'noEmployee';
  if (employee.branchId === null || department === null || !department.open) return 'unplaced';
  if (employee.status === 'exited') return 'exited';
  return department.branchId === employee.branchId ? null : 'placementMismatch';
};

/**
 * Why a buyer may not draft a document of the branch they work in (P3 plan §4.2): what their
 * placement lacks, under the codes a purchase request's create answers with, in the document's own
 * words.
 */
export const placementRefusal = (problem: PlacementProblem, message: string): AppError => {
  const details = [{ field: 'requester', code: problem, message }];
  return problem === 'exited'
    ? new AppError(ErrorCodes.ADMINISTRATION_EMPLOYEE_EXITED, 422, message, { details })
    : new AppError(ErrorCodes.ADMINISTRATION_TRANSITION_BLOCKED, 422, message, { details });
};

/** What each lack of a place is said as, to whoever would raise a request. */
const REQUESTER_WORDS: Record<PlacementProblem, (request: string) => string> = {
  noEmployee: () => 'the login names no employee to raise a request',
  unplaced: () => 'the employee has no branch or no department, or only a closed one',
  exited: (request) => `a ${request} is raised by a current employee`,
  placementMismatch: () => 'the employee’s branch is not the branch of their department',
};

/**
 * Why the caller may not raise a request (OD-16 A; P2 plan §4.2): what their placement lacks, in the
 * words of a requester. `request` names the document: «purchase request».
 */
export const requesterRefusal = (problem: PlacementProblem, request: string): AppError =>
  placementRefusal(problem, REQUESTER_WORDS[problem](request));

/**
 * A directory id that names a place. HR's directory answers `String(id)`, so a person with no
 * department reads as 'null'; that is no place either.
 */
const placed = (id: string | null): string | null =>
  id !== null && Types.ObjectId.isValid(id) ? String(new Types.ObjectId(id)) : null;

/** Where the caller's document is filed, or why they have no place to file one. */
export type CreatorPlacement =
  | { problem: PlacementProblem }
  | {
      problem: null;
      employee: DirectoryEmployee;
      copyId: string;
      departmentName: LocalizedString;
      branchId: string;
    };

/** The caller's own employee and department copy as they stand now, judged by `placementProblem`. */
export const creatorPlacement = async (userId: string): Promise<CreatorPlacement> => {
  const employee = await administrationPeopleService.self(userId);
  const departmentId = employee === null ? null : placed(employee.departmentId);
  const department =
    departmentId === null ? null : await departmentRepository.findById(departmentId);
  // A closed branch leaves its copies active, so both are read.
  const branch =
    department === null ? null : await branchRepository.findById(String(department.branchId));
  const problem = placementProblem({
    employee:
      employee === null ? null : { status: employee.status, branchId: placed(employee.branchId) },
    department:
      department === null
        ? null
        : {
            branchId: String(department.branchId),
            open: department.status === 'active' && branch?.status === 'active',
          },
  });
  if (problem !== null) return { problem };
  // No problem leaves neither null; these two checks say so to the type system.
  if (employee === null) return { problem: 'noEmployee' };
  if (department === null) return { problem: 'unplaced' };
  return {
    problem: null,
    employee,
    copyId: String(department._id),
    departmentName: { ar: department.name.ar, en: department.name.en },
    branchId: String(department.branchId),
  };
};
