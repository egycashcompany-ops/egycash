// One-time boot migration to the Employee-registry shape (frozen design §10). Idempotent:
// only touches documents that predate the registry (detected by a missing `origin` field);
// safe on every boot. Mapping:
//   - `terminated` → `exited` + a termination-typed exit subdocument (from the last status
//     event; `eligibleForRehire: false` — legacy terminations recorded no decision).
//   - `origin: 'recruitment'`, one employment period from `hiredAt`, `probation: null`
//     (no retroactive probation for existing actives).
//   - `personal` copied ONCE from the linked applicant's RAW document (nationalId raw —
//     masking stays a DTO concern), with a minimal placeholder if the applicant is gone.
//   - A `hire` Personnel Action (seq 1) is synthesized so every history starts uniformly;
//     `statusHistory[0]` is linked to it and the trail is frozen thereafter.
import { Types } from 'mongoose';
import { reconcileDeclaredIndexes } from '../../../../shared/base/index-drift';
import { normalizeArabic } from '../../shared/arabic';
import { cairoCalendarDate, cairoToday } from '../../shared/business-date';
import { applicantService } from '../../recruitment/applicants';
// Deliberately NOT the employee-actions barrel: the barrel pulls in the actions service,
// which imports this feature's barrel — the repository file alone keeps the graph acyclic.
import { employeeActionRepository } from '../employee-actions/employee-action.repository';
import { EmployeeActionModel } from '../employee-actions/employee-action.model';
import { EmployeeModel, type EmployeePersonalData } from './employee.model';

interface LegacyEmployee {
  _id: Types.ObjectId;
  code: string;
  status: string;
  hiredAt: Date;
  updatedAt: Date;
  applicantId?: Types.ObjectId | null;
  applicantCode?: string | null;
  statusHistory?: {
    from: string | null;
    to: string;
    reason: string | null;
    effectiveDate: Date;
    at: Date;
    by: Types.ObjectId | null;
  }[];
}

const placeholderPersonal = (nameFallback: string): EmployeePersonalData => ({
  fullNameAr: nameFallback,
  fullNameEn: null,
  searchName: normalizeArabic(nameFallback),
  nationalId: null,
  birthDate: null,
  gender: null,
  nationality: 'Egyptian',
  placeOfBirth: null,
  photoFileId: null,
  maritalStatus: null,
  religion: null,
  nationalIdExpiry: null,
  dependentsCount: null,
  contact: { primaryPhone: 'N/A', secondaryPhone: null, email: null, preferredContactChannel: null },
  officialAddress: null,
  currentAddress: null,
  military: null,
  education: null,
  experience: [],
  drivingLicenses: [],
  certifications: [],
  references: [],
});

/** Build the owned personal snapshot from the applicant's raw document (frozen design I5). */
export const personalFromApplicant = (a: {
  fullNameAr: string;
  fullNameEn: string | null;
  searchName: string;
  nationalId: string | null;
  birthDate: Date | null;
  gender: EmployeePersonalData['gender'];
  nationality: string;
  placeOfBirth: string | null;
  photoFileId: Types.ObjectId | null;
  maritalStatus: EmployeePersonalData['maritalStatus'];
  religion: string | null;
  nationalIdExpiry: Date | null;
  dependentsCount: number | null;
  contact: EmployeePersonalData['contact'];
  officialAddress: EmployeePersonalData['officialAddress'];
  currentAddress: EmployeePersonalData['currentAddress'];
  military: EmployeePersonalData['military'];
  education: EmployeePersonalData['education'];
  experience: EmployeePersonalData['experience'];
  drivingLicenses: EmployeePersonalData['drivingLicenses'];
  certifications: string[];
  references: EmployeePersonalData['references'];
}): EmployeePersonalData => ({
  fullNameAr: a.fullNameAr,
  fullNameEn: a.fullNameEn,
  searchName: a.searchName,
  nationalId: a.nationalId,
  birthDate: a.birthDate,
  gender: a.gender,
  nationality: a.nationality,
  placeOfBirth: a.placeOfBirth,
  photoFileId: a.photoFileId,
  maritalStatus: a.maritalStatus,
  religion: a.religion,
  nationalIdExpiry: a.nationalIdExpiry,
  dependentsCount: a.dependentsCount,
  contact: { ...a.contact },
  officialAddress: a.officialAddress === null ? null : { ...a.officialAddress },
  currentAddress: a.currentAddress === null ? null : { ...a.currentAddress },
  military: a.military === null ? null : { ...a.military },
  education: a.education === null ? null : { ...a.education },
  experience: a.experience.map((e) => ({ ...e })),
  drivingLicenses: a.drivingLicenses.map((d) => ({ ...d })),
  certifications: [...a.certifications],
  references: a.references.map((r) => ({ ...r })),
});

/**
 * Bring the employee collection's indexes back to what the schema declares.
 *
 * This replaces a bespoke migration that dropped one index by name, and its successor that dropped
 * one index by shape. Both were the right idea at the wrong altitude: `employeeNumber` was relaxed
 * from unique to plain (ADR-017), `ux_offer` and `ux_userId` were made partial, and every database
 * built before any of those changes still enforces the old shape — Mongoose never rewrites an
 * index that already exists. The go-live import failed on the second of these after the first had
 * been fixed by hand, which is the signal that the property wanted is "every declared index has
 * the options it declares", checked for all of them at once. See `shared/base/index-drift.ts`.
 *
 * A no-op from the second boot onward, and on a fresh install.
 */
export const migrateEmployeeIndexes = async (): Promise<void> => {
  await reconcileDeclaredIndexes(EmployeeModel as unknown as Parameters<typeof reconcileDeclaredIndexes>[0]);
};

/**
 * Free the company numbers external people were given.
 *
 * Registering an external person used to draw a number from the company's sequence, kept as their
 * `employeeNumber` behind the code HR typed («C2»). Nobody saw it, but it held the company code with
 * that number: «لما بضيف موظف جديد بكود 99200042 … هذا الرقم مسجَّل بالفعل للموظف C2». The register
 * check now leaves external people out (`findHoldingNumber`), yet the number still names them: a
 * device punch for 2943 (`findByEmployeeNumberSystem`) would find C2, not the person hired as
 * 99200042. An external person's number is now their code; each one registered before is given it.
 *
 * Only a number in the counter's shape (digits) that is not the code is touched: that is a drawn
 * one. A code changed by hand later leaves the person's number at the code they were registered
 * with, which is no company number, and that is left alone. Idempotent; returns how many.
 */
export const migrateExternalEmployeeNumbers = async (): Promise<number> => {
  const result = await EmployeeModel.collection.updateMany(
    {
      origin: 'external',
      employeeNumber: { $regex: '^[0-9]+$' },
      $expr: { $ne: ['$employeeNumber', '$code'] },
    },
    [{ $set: { employeeNumber: '$code' } }],
  );
  return result.modifiedCount;
};

export const migrateEmployeesToRegistry = async (): Promise<number> => {
  const legacy = (await EmployeeModel.collection
    .find({ origin: { $exists: false } })
    .toArray()) as unknown as LegacyEmployee[];
  for (const doc of legacy) {
    const id = doc._id;
    const applicant =
      doc.applicantId == null ? null : await applicantService.findByIdSystem(String(doc.applicantId));
    const personal =
      applicant === null
        ? placeholderPersonal(doc.applicantCode ?? doc.code)
        : personalFromApplicant(applicant);

    const history = doc.statusHistory ?? [];
    const last = history.length > 0 ? history[history.length - 1] : undefined;
    const wasTerminated = doc.status === 'terminated';
    const exit = wasTerminated
      ? {
          type: 'termination' as const,
          reason: last?.reason ?? null,
          effectiveDate: last?.effectiveDate ?? doc.updatedAt,
          eligibleForRehire: false,
          by: last?.by ?? null,
        }
      : null;

    // Synthesize the hire action (idempotent via the unique (employeeId, seq) index).
    const hireAction = await employeeActionRepository.ensureHireAction({
      employeeId: id,
      employeeCode: doc.code,
      hiredAt: doc.hiredAt,
      by: history[0]?.by ?? null,
    });

    const linkedHistory = history.map((h, i) => ({
      ...h,
      actionId: i === 0 ? hireAction._id : null,
    }));

    await EmployeeModel.collection.updateOne(
      { _id: id },
      {
        $set: {
          origin: 'recruitment',
          personal,
          probation: null,
          exit,
          employmentPeriods: [
            {
              hiredAt: doc.hiredAt,
              exitedAt: exit === null ? null : exit.effectiveDate,
              exitType: exit === null ? null : exit.type,
            },
          ],
          actionSeq: 1,
          statusHistory: linkedHistory,
          ...(wasTerminated ? { status: 'exited' } : {}),
        },
      },
    );
  }
  return legacy.length;
};

/**
 * Give every employee written before «فرع التشغيل» existed an operating branch (operating-branch
 * design §4.3).
 *
 * Until now a person always worked at their appointment branch, so the operating branch is the
 * appointment branch, and its history is the appointment branch's: every applied transfer that
 * changed `branchId` becomes one move, on the transfer's effective date. Some branch changes left no
 * such entry (a roster import, a rehire before the rehire recorded its branch); when the last move
 * ends anywhere but today's appointment branch, one closing move to it is added, on the hiring date
 * when that comes after the last move, otherwise today. A seconded person can only come later,
 * through the new action. A row that already has the field is never touched, so the step is
 * idempotent and a no-op from the second boot onward. Returns how many rows it filled.
 */
export const migrateOperatingBranch = async (): Promise<number> => {
  const pending = (await EmployeeModel.collection
    .find({ operatingBranchId: { $exists: false } }, { projection: { _id: 1, branchId: 1, hiredAt: 1 } })
    .toArray()) as unknown as { _id: Types.ObjectId; branchId?: Types.ObjectId | null; hiredAt?: Date | null }[];
  const rows = pending.filter((doc) => doc.branchId != null);
  if (rows.length === 0) return 0;

  const transfers = await EmployeeActionModel.find({
    employeeId: { $in: rows.map((doc) => doc._id) },
    status: 'applied',
    'changes.field': 'branchId',
  })
    .select({ employeeId: 1, effectiveDate: 1, changes: 1 })
    .lean()
    .exec();
  const movesOf = new Map<string, { from: Types.ObjectId; to: Types.ObjectId; effectiveDate: Date }[]>();
  for (const action of transfers) {
    for (const change of action.changes) {
      if (change.field !== 'branchId') continue;
      const from = String(change.from);
      const to = String(change.to);
      if (!Types.ObjectId.isValid(from) || !Types.ObjectId.isValid(to)) continue;
      const key = String(action.employeeId);
      movesOf.set(key, [
        ...(movesOf.get(key) ?? []),
        {
          from: new Types.ObjectId(from),
          to: new Types.ObjectId(to),
          effectiveDate: cairoCalendarDate(action.effectiveDate),
        },
      ]);
    }
  }
  const historyOf = (doc: (typeof rows)[number]) => {
    const moves = movesOf.get(String(doc._id)) ?? [];
    const last = [...moves].sort((a, b) => a.effectiveDate.getTime() - b.effectiveDate.getTime()).at(-1);
    if (last === undefined || String(last.to) === String(doc.branchId)) return moves;
    const hired = doc.hiredAt == null ? null : cairoCalendarDate(doc.hiredAt);
    const closedOn = hired !== null && hired.getTime() > last.effectiveDate.getTime() ? hired : cairoToday();
    return [...moves, { from: last.to, to: doc.branchId as Types.ObjectId, effectiveDate: closedOn }];
  };

  const result = await EmployeeModel.collection.bulkWrite(
    rows.map((doc) => ({
      updateOne: {
        filter: { _id: doc._id, operatingBranchId: { $exists: false } },
        update: {
          $set: {
            operatingBranchId: doc.branchId,
            operatingBranchMoves: historyOf(doc),
          },
        },
      },
    })),
    { ordered: false },
  );
  return result.modifiedCount;
};
