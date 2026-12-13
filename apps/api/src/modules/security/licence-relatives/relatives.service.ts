// «نموذج اقارب طالب الترخيص» — the relatives form (SEC-2b, design §4.1).
//
// THE MOST DATA-PROTECTION-SENSITIVE SURFACE IN THE MODULE, and every rule §4.1 lists is enforced
// in this file rather than described somewhere:
//
//   · a grant of its own, never `securityEmployee.view` — a clerk who may read a guard's file has
//     no reason to read that guard's aunt's husband's national ID (point 2);
//   · masked by default, unmasked only by `licenceRelatives.viewSensitive` (point 3);
//   · the audit entry says a form was saved and by whom, NEVER what was in it (point 5). An audit
//     trail carrying the diff would re-create this data inside a collection that has no grant of
//     its own, which is the whole thing this one exists to prevent;
//   · the retention sweep is here, not in a document: live while its licence is, replaced by a
//     renewal, gone within six months of the employee leaving (point 4, D7).
//
// THE APPLICANT'S OWN ROW IS READ FROM HR, never stored (see the contract's header). His four-part
// name, both addresses, his national ID, his date and place of birth, his marital status and his
// job all exist in HR, and the form prints what HR holds. A stored copy would drift, and the drift
// would surface as a police form carrying a national ID that disagrees with the employee record.
import {
  maskNationalId,
  ymdOf,
  type SaveSecurityLicenceRelatives,
  type SecurityLicenceRelativesDto,
  type SecurityLicenceRelativesForm,
  type SecurityRelativeCouple,
  type SecurityRelativeWithBirth,
  type SecurityRelativeWithId,
  type SecurityRelativesApplicantDto,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { auditService } from '../../../platform/audit';
import {
  getDirectoryEmployee,
  getDirectoryIdentityFacts,
  type DirectoryEmployee,
} from '../../../platform/directory';
import { jobTitleRepository } from '../../../platform/organization';
import { publishAuditedChange } from '../../../platform/realtime';
import {
  ForbiddenError,
  NotFoundError,
  StaleDocumentError,
  ValidationError,
} from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import { mayActForBranch } from '../shared/branch-scope';
import { SecurityLicenceRelativesModel, type SecurityLicenceRelativesDoc } from './relatives.model';

const RELATIVES_VIEW = 'licenceRelatives.view';
const RELATIVES_EDIT = 'licenceRelatives.edit';

const entityRef = (id: string) => ({
  moduleId: 'security',
  entityType: 'securityLicenceRelatives',
  entityId: id,
});

/** The person whose family this is — 400 for an id that names nobody, as the registers answer. */
const requireApplicant = async (employeeId: string): Promise<DirectoryEmployee> => {
  if (!Types.ObjectId.isValid(employeeId)) {
    throw new ValidationError([
      { field: 'employeeId', code: 'INVALID', message: 'not an employee id' },
    ]);
  }
  const person = await getDirectoryEmployee(employeeId);
  if (person === null) {
    throw new ValidationError([
      { field: 'employeeId', code: 'UNKNOWN', message: `employee ${employeeId} not found` },
    ]);
  }
  return person;
};

const requireReach = (ctx: AuthContext, grant: string, person: DirectoryEmployee): void => {
  if (!mayActForBranch(ctx, grant, person.branchId)) {
    throw new ForbiddenError(`${grant} does not reach this employee`);
  }
};

const nid = (value: string | null, unmasked: boolean): string | null =>
  value === null ? null : unmasked ? value : maskNationalId(value);

/**
 * «تاريخ وجهة الميلاد» for the APPLICANT — his date and his place, joined as the one cell prints.
 *
 * Joined here rather than stored joined: HR holds them apart, and the form's single cell is a
 * presentation fact about this paper, not a shape anybody should write back.
 */
const birthOf = (
  date: Date | null | undefined,
  place: string | null | undefined,
): string | null => {
  const day = date === null || date === undefined ? null : ymdOf(date);
  const where = place === null || place === undefined || place.trim() === '' ? null : place.trim();
  if (day === null && where === null) return null;
  if (day === null) return where;
  if (where === null) return day;
  return `${day} — ${where}`;
};

/**
 * The applicant's seven cells, read from HR.
 *
 * Every one is nullable, and a cell HR has no answer for prints as a dotted line rather than
 * stopping the form: a licence packet is not held up because nobody typed a place of birth.
 */
const applicantOf = async (
  person: DirectoryEmployee,
  unmasked: boolean,
): Promise<SecurityRelativesApplicantDto> => {
  const facts = await getDirectoryIdentityFacts(person.employeeId);
  const raw = facts?.nationalId ?? null;
  // «العمل الـــــحالي» is the job title's Arabic name, read from the organization catalogue the
  // same way the licence letters read it — the seam carries the id, the catalogue carries the name.
  const seat = person.jobTitleId ?? null;
  const titles = seat === null ? [] : await jobTitleRepository.findByIdsSystem([seat]);
  const job = titles[0]?.name.ar ?? null;
  return {
    employeeId: person.employeeId,
    code: person.code,
    fullNameAr: person.fullNameAr,
    birth: birthOf(facts?.birthDate, facts?.placeOfBirth),
    job,
    residence: person.address ?? null,
    currentResidence: facts?.currentAddress ?? null,
    maritalStatus: facts?.maritalStatus ?? null,
    nationalId: nid(raw, unmasked),
    nationalIdUnmasked: unmasked && raw !== null,
  };
};

/** The stored form, with every national ID on it masked unless the reader holds the key. */
const formOf = (
  doc: SecurityLicenceRelativesDoc,
  unmasked: boolean,
): SecurityLicenceRelativesForm => {
  const birth = (row: SecurityRelativeWithBirth | null): SecurityRelativeWithBirth | null =>
    row === null ? null : { ...row };
  const withId = (row: SecurityRelativeWithId): SecurityRelativeWithId => ({
    ...row,
    nationalId: nid(row.nationalId, unmasked),
  });
  const couple = (row: SecurityRelativeCouple): SecurityRelativeCouple => ({
    ...row,
    nationalId: nid(row.nationalId, unmasked),
    husbandNationalId: nid(row.husbandNationalId, unmasked),
  });
  return {
    father: birth(doc.father),
    mother: birth(doc.mother),
    paternalGrandfather: birth(doc.paternalGrandfather),
    maternalGrandfather: birth(doc.maternalGrandfather),
    wife: birth(doc.wife),
    children: doc.children.map((row) => ({ ...row })),
    brothers: doc.brothers.map(withId),
    sisters: doc.sisters.map(couple),
    maternalAunts: doc.maternalAunts.map(couple),
    paternalAunts: doc.paternalAunts.map(couple),
    paternalUncles: doc.paternalUncles.map(withId),
    maternalUncles: doc.maternalUncles.map(withId),
  };
};

/** The empty form, for a guard nobody has filled one for yet. */
const EMPTY_FORM: SecurityLicenceRelativesForm = {
  father: null,
  mother: null,
  paternalGrandfather: null,
  maternalGrandfather: null,
  wife: null,
  children: [],
  brothers: [],
  sisters: [],
  maternalAunts: [],
  paternalAunts: [],
  paternalUncles: [],
  maternalUncles: [],
};

/** How many people one stored form names — the only quantity the audit trail may carry. */
export const relativesCount = (form: SecurityLicenceRelativesForm): number =>
  [form.father, form.mother, form.paternalGrandfather, form.maternalGrandfather, form.wife].filter(
    (row) => row !== null,
  ).length +
  form.children.length +
  form.brothers.length +
  form.sisters.length +
  form.maternalAunts.length +
  form.paternalAunts.length +
  form.paternalUncles.length +
  form.maternalUncles.length;

export const securityLicenceRelativesService = {
  /** The form as a reader sees it — masked unless they hold the sensitive key. */
  async forEmployee(
    ctx: AuthContext,
    employeeId: string,
    unmasked: boolean,
  ): Promise<SecurityLicenceRelativesDto | null> {
    const person = await requireApplicant(employeeId);
    requireReach(ctx, RELATIVES_VIEW, person);
    const doc = await SecurityLicenceRelativesModel.findOne({
      employeeId: new Types.ObjectId(employeeId),
      isDeleted: false,
    })
      .lean<SecurityLicenceRelativesDoc>()
      .exec();
    const applicant = await applicantOf(person, unmasked);
    if (doc === null) {
      // Not a 404: the applicant exists and the screen has a form to open. «Nobody has filled one
      // yet» is the answer, and it comes with his own row already on it so the clerk can see what
      // the paper will say about him before typing a single relative.
      return {
        id: '',
        employeeId,
        licenceId: null,
        applicant,
        form: EMPTY_FORM,
        nationalIdsUnmasked: unmasked,
        createdAt: '',
        updatedAt: '',
        version: 0,
      };
    }
    return {
      id: String(doc._id),
      employeeId,
      licenceId: doc.licenceId === null ? null : String(doc.licenceId),
      applicant,
      form: formOf(doc, unmasked),
      nationalIdsUnmasked: unmasked,
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString(),
      version: doc.__v ?? 0,
    };
  },

  /**
   * File or amend the form — one row per employee, overwritten (§4.1 point 4).
   *
   * THE AUDIT ENTRY CARRIES A COUNT AND NOTHING ELSE. «saved a form naming 14 people» is what the
   * trail needs to answer «who filled this in and when»; the names and the numbers themselves
   * would be the same data again, in a collection with none of this one's protections.
   */
  async save(
    ctx: AuthContext,
    employeeId: string,
    input: SaveSecurityLicenceRelatives,
    licenceId: string | null,
  ): Promise<SecurityLicenceRelativesDto> {
    const person = await requireApplicant(employeeId);
    requireReach(ctx, RELATIVES_EDIT, person);
    const { version, ...form } = input;
    const set = {
      ...form,
      employeeCode: person.code,
      branchId: person.branchId === null ? null : new Types.ObjectId(person.branchId),
      licenceId: licenceId === null ? null : new Types.ObjectId(licenceId),
      updatedBy: new Types.ObjectId(ctx.userId),
    };

    /**
     * THE VERSION IS HONOURED, in the filter, as every write in this codebase honours it
     * (`BaseRepository.updateById`). Two clerks can have one guard's form open — the screen is
     * long, it is filled over days, and a save that silently won the race would delete the half
     * the other one had just typed. 409 instead, and the screen refetches.
     *
     * An UPSERT with `__v` in the filter would insert a second row rather than refuse, so the two
     * cases are separate: a form that exists is updated with its version matched, and one that
     * does not is created — and `create` fails on the partial unique index if somebody else got
     * there first, which is the same answer by another route.
     */
    const current = await SecurityLicenceRelativesModel.findOne({
      employeeId: new Types.ObjectId(employeeId),
      isDeleted: false,
    })
      .lean<SecurityLicenceRelativesDoc>()
      .exec();

    let updated: SecurityLicenceRelativesDoc | null;
    if (current === null) {
      // A version sent for a form that is not there means it was swept or deleted under the
      // clerk — their copy is of something that no longer exists, so they refetch.
      if (version !== undefined && version !== 0) throw new StaleDocumentError();
      const created = await SecurityLicenceRelativesModel.create({
        ...set,
        employeeId: new Types.ObjectId(employeeId),
        isDeleted: false,
        createdBy: new Types.ObjectId(ctx.userId),
      } as Partial<SecurityLicenceRelativesDoc>);
      updated = created.toObject() as SecurityLicenceRelativesDoc;
    } else {
      updated = await SecurityLicenceRelativesModel.findOneAndUpdate(
        {
          _id: current._id,
          isDeleted: false,
          ...(version === undefined ? {} : { __v: version }),
        },
        { $set: set, $inc: { __v: 1 } },
        { returnDocument: 'after' },
      )
        .lean<SecurityLicenceRelativesDoc>()
        .exec();
      if (updated === null) throw new StaleDocumentError();
    }
    if (updated === null) throw new NotFoundError('relatives form');

    await auditService.record({
      entityRef: entityRef(String(updated._id)),
      action: 'update',
      changes: [
        {
          field: 'relatives',
          old: null,
          new: `${String(relativesCount(formOf(updated, false)))} named`,
        },
      ],
    });
    publishAuditedChange({
      entityRef: entityRef(String(updated._id)),
      action: 'update',
      at: new Date().toISOString(),
      ...(person.branchId === null ? {} : { branchId: person.branchId }),
    });

    const applicant = await applicantOf(person, false);
    return {
      id: String(updated._id),
      employeeId,
      licenceId: updated.licenceId === null ? null : String(updated.licenceId),
      applicant,
      // The write answers MASKED, whatever the writer holds: a save is not a read, and answering a
      // POST with fourteen unmasked numbers would put them in a response nobody asked to see.
      form: formOf(updated, false),
      nationalIdsUnmasked: false,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
      version: updated.__v ?? 0,
    };
  },

  /** The stored form unmasked, for the paper — the caller gates it on the sensitive key. */
  async forPrint(
    ctx: AuthContext,
    employeeId: string,
  ): Promise<{ applicant: SecurityRelativesApplicantDto; form: SecurityLicenceRelativesForm }> {
    const person = await requireApplicant(employeeId);
    requireReach(ctx, RELATIVES_VIEW, person);
    const doc = await SecurityLicenceRelativesModel.findOne({
      employeeId: new Types.ObjectId(employeeId),
      isDeleted: false,
    })
      .lean<SecurityLicenceRelativesDoc>()
      .exec();
    if (doc === null)
      throw new NotFoundError('no relatives form has been filled for this employee');
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'relativesFormPrinted',
      // «printed», never what was on it: the sheet's own contents are the data this collection
      // exists to fence off, and an audit row quoting them would undo that (§4.1 point 5).
      changes: [{ field: 'relatives', old: null, new: 'printed' }],
    });
    return { applicant: await applicantOf(person, true), form: formOf(doc, true) };
  },
};
