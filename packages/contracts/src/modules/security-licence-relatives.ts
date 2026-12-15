// «نموذج اقارب طالب الترخيص بمزاولة المهنه» — the fifth paper of the professional-licence packet
// (SEC-2b, security-module-design §4.1; owner's file of 2026-11-30, resolving §9 Q1).
//
// «وثيقة التعارف» turned out not to be a page of its own: it is the one paper in the packet that
// collects data the system does not already hold. The owner's instruction was «أنا عايزه يملا
// بيانات الوثيقة إلكترونياً بس تظهرلى بالشكل دا» — captured as a structured form, printed in his
// layout, which is the treatment `hiring-papers.ts` gives his fourteen hiring papers.
//
// THIS IS THE MOST DATA-PROTECTION-SENSITIVE THING IN THE MODULE, and not by a little. Every other
// collection here holds facts about employees. This one holds the NATIONAL IDS OF PEOPLE WHO DO NOT
// WORK HERE AND NEVER WILL — a guard's brothers, his uncles, and his sisters' husbands. Everything
// below follows from that:
//
//   · its own collection and its own grant, never fields on the employee and never behind
//     `securityEmployee.view` — a clerk who may read a guard's file has no reason to read that
//     guard's aunt's husband's national ID (§4.1 points 1–2);
//   · masked by default, unmasked only by a `viewSensitive`-class key (§4.1 point 3);
//   · never an audit-log `change` value in the clear (§4.1 point 5);
//   · kept while the licence it was filed for is live, replaced by a renewal's newer form, and gone
//     within six months of the employee leaving — the purpose it was collected for is ONE licence,
//     so when that ends the justification ends, which is also what Law 151/2020 requires. Enforced
//     by a sweep, because a retention rule nobody runs is a sentence in a document (§4.1 point 4,
//     D7, owner's answer to §9 Q7).
//
// THE APPLICANT'S OWN SEVEN CELLS ARE NOT STORED HERE. HR holds every one of them — his four-part
// name and both addresses, his national ID, his date and place of birth, his marital status, his
// job — so the form READS them when it prints. Re-typing them would be a second copy that drifts,
// the mistake decision D2 refused for the documents, and here the drift would surface as a police
// form carrying a national ID that disagrees with the employee record.
import { z } from 'zod';
import { integer, utf16Max, validBeforeTransform, zod3Number } from '../common/zod-compat.js';
import { objectId } from '../common/index.js';

/**
 * The form's own note is a modelling instruction, not a nicety:
 *
 *   «يراعي عدم اغفال اي من الاقارب وكتابة جميع الاسماء رباعيآ وتاريخ الميلاد للاقارب وكذا كتابة
 *    المتوفيين إن وجد»
 *
 * «وكذا كتابة المتوفيين إن وجد» — write in the dead ones too. So every relative carries `deceased`,
 * and NO national ID is ever required: nobody holds the card of an uncle who died in 1998, and a
 * required field would be filled with a zero or a dash, which is worse than an empty one.
 */
export interface SecurityRelativeBase {
  /** رباعياً — the four-part name the form asks for everywhere. */
  name: string;
  /** محل الاقامة */
  residence: string | null;
  /** «وكذا كتابة المتوفيين إن وجد» — the form's own instruction. */
  deceased: boolean;
}

/**
 * The blocks the form gives a BIRTH cell: parents, both grandfathers, the wife, the children.
 *
 * `birth` IS ONE FIELD and holds «تاريخ وجهة الميلاد» — the date and the place together, as the
 * owner's single cell asks for them. Splitting it into a date and a place would make a clerk
 * invent a precision the paper does not ask for: for a relative, and especially a dead one, «مواليد
 * ١٩٥٨ القليوبية» is often the whole of what the family knows. A `YYYY-MM-DD` here would be a
 * guess formatted to look like a fact.
 */
export interface SecurityRelativeWithBirth extends SecurityRelativeBase {
  birth: string | null;
  /** «عملة» / «عملها» / «العمل» — his or her occupation, as the block spells it. */
  job: string | null;
}

/** The blocks the form gives a NATIONAL ID cell: brothers, paternal uncles, maternal uncles. */
export interface SecurityRelativeWithId extends SecurityRelativeBase {
  /** الرقم القومي — stored unmasked, egressed masked unless the reader holds the sensitive key. */
  nationalId: string | null;
  /** العمل الحالي */
  job: string | null;
}

/**
 * Sisters, maternal aunts and paternal aunts — the one block shape that names TWO people.
 *
 * The form asks for her name and her husband's, and a national ID under each. The husband is the
 * sharpest case of what §4.1 is about: he is a stranger to this company twice over, and the system
 * is asked to hold his identity-card number because a police station wants it on a form.
 */
export interface SecurityRelativeCouple extends SecurityRelativeBase {
  nationalId: string | null;
  /** اسم زوج الاخت / اسم زوج الخالة / اسم زوج العمات */
  husbandName: string | null;
  husbandNationalId: string | null;
  /** العمل الحالي للزوج */
  husbandJob: string | null;
}

/**
 * The thirteen blocks, named as the paper names them.
 *
 * Named fields rather than one array with a `kind` discriminator, because the paper is the
 * specification: «الزوجة» is one person and «الاخوة الذكور» is a list, and a flat array would let a
 * form hold two wives and four fathers and still typecheck. The render walks these in the owner's
 * order, which is the order below.
 */
export interface SecurityLicenceRelativesForm {
  father: SecurityRelativeWithBirth | null;
  mother: SecurityRelativeWithBirth | null;
  /** اسم جد الطالب — the applicant's paternal grandfather. */
  paternalGrandfather: SecurityRelativeWithBirth | null;
  /** اسم الجد للوالدة — his mother's father. */
  maternalGrandfather: SecurityRelativeWithBirth | null;
  wife: SecurityRelativeWithBirth | null;
  children: SecurityRelativeWithBirth[];
  /** الاخوة الذكور */
  brothers: SecurityRelativeWithId[];
  /** الاخوات الاناث — her name and her husband's, with both national IDs. */
  sisters: SecurityRelativeCouple[];
  /** الخالات */
  maternalAunts: SecurityRelativeCouple[];
  /** العمات */
  paternalAunts: SecurityRelativeCouple[];
  /** الاعمام */
  paternalUncles: SecurityRelativeWithId[];
  /** الاخوال */
  maternalUncles: SecurityRelativeWithId[];
}

/**
 * How many rows one block may carry.
 *
 * The owner's paper prints three or four blank rows per block, which is a page-layout fact and not
 * a limit on anybody's family — a guard with six brothers has six brothers. The cap here exists
 * for the opposite reason: a request that claims two hundred uncles is a mistake or an attack, and
 * this is the register where the cost of storing junk is somebody's identity-card number.
 */
export const SECURITY_RELATIVES_MAX_PER_BLOCK = 30;

const trimmed = (max: number) => z.string().trim().min(1).check(utf16Max(max));
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .check(utf16Max(max))
    .check(validBeforeTransform())
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional();

/**
 * A national ID as this form takes it: fourteen digits, or nothing.
 *
 * NOT the strict national-ID schema HR validates an employee's card with. HR checks the century
 * digit, the governorate code and the checksum because an employee's own number is typed from the
 * card in front of the clerk and a typo there is a payroll problem. Here the number is read off a
 * photocopy of a brother's card, or recited over the phone, and refusing a shape this form is
 * allowed to carry would stop a licence packet over a digit nobody can check tonight. Fourteen
 * digits is the honest validation: enough to catch a phone number pasted into the wrong box.
 */
const nationalId = z
  .string()
  .trim()
  .regex(/^\d{14}$/u, 'national ID must be fourteen digits')
  .nullable()
  .optional();

const RelativeBaseShape = {
  name: trimmed(200),
  residence: optionalText(300),
  deceased: z.boolean().default(false),
};

export const SecurityRelativeWithBirthSchema = z
  .object({ ...RelativeBaseShape, birth: optionalText(200), job: optionalText(200) })
  .strict();

export const SecurityRelativeWithIdSchema = z
  .object({ ...RelativeBaseShape, nationalId, job: optionalText(200) })
  .strict();

export const SecurityRelativeCoupleSchema = z
  .object({
    ...RelativeBaseShape,
    nationalId,
    husbandName: optionalText(200),
    husbandNationalId: nationalId,
    husbandJob: optionalText(200),
  })
  .strict();

const block = <T extends z.ZodTypeAny>(row: T) =>
  z.array(row).max(SECURITY_RELATIVES_MAX_PER_BLOCK).default([]);

/**
 * Filing or amending a form.
 *
 * Every block is optional and every one defaults to empty, because a form is filled over days from
 * what a family can tell you — and a half-filled form that saves is how a clerk keeps the half they
 * have. The paper's own completeness note («يراعي عدم اغفال اي من الاقارب») is an instruction to the
 * applicant, not a validation rule: the system refusing to store what it was told, until it is told
 * everything, would lose the lot.
 */
export const SaveSecurityLicenceRelativesSchema = z
  .object({
    father: SecurityRelativeWithBirthSchema.nullable().optional(),
    mother: SecurityRelativeWithBirthSchema.nullable().optional(),
    paternalGrandfather: SecurityRelativeWithBirthSchema.nullable().optional(),
    maternalGrandfather: SecurityRelativeWithBirthSchema.nullable().optional(),
    wife: SecurityRelativeWithBirthSchema.nullable().optional(),
    children: block(SecurityRelativeWithBirthSchema),
    brothers: block(SecurityRelativeWithIdSchema),
    sisters: block(SecurityRelativeCoupleSchema),
    maternalAunts: block(SecurityRelativeCoupleSchema),
    paternalAunts: block(SecurityRelativeCoupleSchema),
    paternalUncles: block(SecurityRelativeWithIdSchema),
    maternalUncles: block(SecurityRelativeWithIdSchema),
    /** The optimistic-concurrency token, as every write in this API takes one. */
    version: zod3Number().check(integer()).min(0).optional(),
  })
  .strict();
export type SaveSecurityLicenceRelatives = z.infer<typeof SaveSecurityLicenceRelativesSchema>;

/**
 * Which licence cycle a save files the form against (§4.1 point 4).
 *
 * In the QUERY and not the body, because it is not part of the family: it says what this form was
 * collected FOR, which is what its retention hangs off. Optional — a clerk may fill the form before
 * the cycle is opened, and the sweep then falls back to the employee's own standing.
 */
export const SecurityLicenceRelativesQuerySchema = z
  .object({ licenceId: objectId().optional() })
  .strict();
export type SecurityLicenceRelativesQuery = z.infer<typeof SecurityLicenceRelativesQuerySchema>;

/**
 * The applicant's own row, as the form PRINTS it — read from HR, never stored on this collection.
 *
 * It is on the DTO so the screen can show the clerk what the paper will say about the man himself,
 * and every field is nullable because the honest rendering of a cell HR has no answer for is an
 * empty cell on the form — not a guess, and not a refusal to print the form at all.
 */
export interface SecurityRelativesApplicantDto {
  employeeId: string;
  code: string;
  /** الاســــم رباعــــيآ */
  fullNameAr: string;
  /** تاريخ وجهة الميلاد — HR's birth date and place of birth, joined as the single cell prints. */
  birth: string | null;
  /** العمل الـــــحالي — the job title's name, from the organization catalogue. */
  job: string | null;
  /** محل الاقــــــــامة — HR's official address. */
  residence: string | null;
  /** محل الاقامة الحالي — where he lives now, when HR holds it apart from the official one. */
  currentResidence: string | null;
  /** الحالة الاجتماعية */
  maritalStatus: string | null;
  /** الرقم الـــقومـــــي — masked unless `nationalIdUnmasked`. */
  nationalId: string | null;
  nationalIdUnmasked: boolean;
}

export interface SecurityLicenceRelativesDto {
  id: string;
  employeeId: string;
  /** The licence cycle this form was filed for — what its retention is tied to (§4.1 point 4). */
  licenceId: string | null;
  applicant: SecurityRelativesApplicantDto;
  form: SecurityLicenceRelativesForm;
  /**
   * Whether the national IDs in `form` are printed in full.
   *
   * One flag for the whole form rather than one per row: the grant is not per-relative, and a
   * screen that showed some IDs masked and others not would be telling the reader something about
   * the data instead of about their own permissions.
   */
  nationalIdsUnmasked: boolean;
  /** ISO instants. */
  createdAt: string;
  updatedAt: string;
  version: number;
}
