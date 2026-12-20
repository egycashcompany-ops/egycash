import { type PastApplicationDto } from '@ecms/contracts';
import { type PastApplicationDoc } from './past-application.model';

export const toPastApplicationDto = (doc: PastApplicationDoc): PastApplicationDto => ({
  id: String(doc._id),
  fullName: doc.fullName,
  jobTitle: doc.jobTitle,
  site: doc.site,
  phases: doc.phases.map(({ phase, result, text }) => ({ phase, result, text })),
  outcome: doc.outcome,
  rejectedAt: doc.rejectedAt,
  hiringText: doc.hiringText,
  armamentText: doc.armamentText,
  notes: doc.notes,
  examinedOn: doc.examinedOn ?? null,
  fileName: doc.fileName,
  importedAt: doc.createdAt.toISOString(),
});
