// An applicant's NAME, corrected on their file, reaches every table that shows it.
//
// Each recruitment record keeps a copy of the name from when it was made (screening, interviews,
// evaluations, document sets, job offers, batch members), so a list can be drawn without reading
// every applicant. Nothing used to refresh those copies: correcting a name on the file left the old
// one in every table (owner, 2026-12-17: «if i edit the name of someone the name of tables still
// holding the previous name»).
//
// On `hr.applicant.updated` and `hr.applicant.identityVerified` — the two acts that can change the
// name — the current name is read from the file and written over every copy that differs. The
// National-ID number on an open batch member follows the same way, since it prints on the list.
//
// BATCHES: only OPEN ones (draft, issued). A closed or cancelled batch is the record of what went
// out and keeps what it said. An issued batch whose list changed has its package queued again, so
// the downloadable PDF carries the corrected name; the earlier PDF stays in Files.
import {
  HrEvaluationBatchEvents,
  HrEvents,
  type EventEnvelope,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import { logger } from '../../../infrastructure/logging/logger';
import { emit, subscribe } from '../../../platform/kernel/event-bus';
import { applicantService } from './applicants';
import { ApplicantDocumentSetModel } from './applicant-documents/applicant-document.model';
import { EvaluationModel } from './evaluations/evaluation.model';
import { EvaluationBatchModel } from './evaluation-batches/evaluation-batch.model';
import { InterviewModel } from './interviews/interview.model';
import { JobOfferModel } from './job-offers/job-offer.model';
import { ScreeningModel } from './screening/screening.model';

/** Bring every stored copy of one applicant's name (and an open batch's ID number) up to date. */
export const followApplicantName = async (applicantId: string, actorId?: string): Promise<void> => {
  if (!Types.ObjectId.isValid(applicantId)) return;
  const applicant = await applicantService.findByIdSystem(applicantId);
  const name = applicant?.fullNameAr?.trim() ?? '';
  if (applicant === null || name === '') return;
  const oid = new Types.ObjectId(applicantId);
  const stale = { applicantId: oid, applicantName: { $ne: name } };

  await Promise.all(
    [ScreeningModel, InterviewModel, EvaluationModel, ApplicantDocumentSetModel, JobOfferModel].map(
      (model) =>
        (model as typeof ScreeningModel)
          .updateMany(stale, { $set: { applicantName: name } })
          .exec(),
    ),
  );

  const nationalId = applicant.nationalId ?? null;
  const open = await EvaluationBatchModel.find(
    { status: { $in: ['draft', 'issued'] }, 'items.applicantId': oid },
    { _id: 1, code: 1, status: 1, items: 1 },
  )
    .lean<
      {
        _id: Types.ObjectId;
        code: string;
        status: string;
        items: { applicantId: Types.ObjectId; applicantName: string; nationalId: string | null; result: string }[];
      }[]
    >()
    .exec();
  for (const batch of open) {
    const changed = batch.items.some(
      (i) =>
        String(i.applicantId) === applicantId &&
        i.result !== 'voided' &&
        (i.applicantName !== name || (nationalId !== null && i.nationalId !== nationalId)),
    );
    if (!changed) continue;
    const issued = batch.status === 'issued';
    await EvaluationBatchModel.updateOne(
      { _id: batch._id },
      {
        $set: {
          'items.$[it].applicantName': name,
          ...(nationalId === null ? {} : { 'items.$[it].nationalId': nationalId }),
          ...(issued ? { 'package.status': 'queued', 'package.error': null } : {}),
        },
      },
      { arrayFilters: [{ 'it.applicantId': oid, 'it.result': { $ne: 'voided' } }] },
    ).exec();
    if (issued) {
      await emit(
        HrEvaluationBatchEvents.BatchGenerated,
        { batchId: String(batch._id), code: batch.code },
        { reliable: true, ...(actorId === undefined ? {} : { actorId }) },
      );
    }
  }
};

let registered = false;

export const registerApplicantNameFollow = (): void => {
  if (registered) return;
  registered = true;
  for (const event of [HrEvents.ApplicantUpdated, HrEvents.ApplicantIdentityVerified]) {
    subscribe(event, `hr.recruitment.name-follow.${event}`, async (envelope: EventEnvelope) => {
      const { applicantId } = envelope.payload as { applicantId?: string };
      if (applicantId === undefined) return;
      await followApplicantName(applicantId, envelope.actorId).catch((error: unknown) =>
        logger.warn({ err: error, applicantId }, 'applicant name follow failed'),
      );
    });
  }
};
