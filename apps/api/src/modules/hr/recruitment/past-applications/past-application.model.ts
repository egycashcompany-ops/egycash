// An application from before ECMS, as the company's own sheet recorded it.
//
// NOT an applicant. An applicant is a live candidate with a phone, a source and a place in the
// queues; these people are history, and putting four thousand of them in the pipeline would bury
// the ones who are waiting. They are read beside an applicant, when the same person applies again.
//
// `_id` IS THE LINE: a hash of who, for what job and at which site (`past-application-rows.ts`), so
// the same file uploaded twice writes the same documents. It needs no index of its own to hold,
// which matters because production builds new indexes only when an operator says so.
import { Schema, model, type Types } from 'mongoose';
import {
  PAST_APPLICATION_OUTCOMES,
  PAST_APPLICATION_PHASES,
  PAST_APPLICATION_PHASE_RESULTS,
  type PastApplicationOutcome,
  type PastApplicationPhase,
  type PastApplicationPhaseDto,
} from '@ecms/contracts';
import {
  baseFields,
  baseSchemaOptions,
  type BaseDocFields,
} from '../../../../shared/base/base.model';

/** HR's word on whether one applicant is this person. */
export interface PastApplicationDecision {
  applicantId: Types.ObjectId;
  samePerson: boolean;
  by: Types.ObjectId | null;
  at: Date;
}

export interface PastApplicationDoc extends BaseDocFields {
  contentHash: string;
  fullName: string;
  nameKey: string;
  nameLookupKey: string;
  jobTitle: string | null;
  site: string | null;
  /** The branch `site` names, when it names one — the data scope of the list. */
  branchId: Types.ObjectId | null;
  /** Never set: the sheet has no departments. Declared so a department-scoped reader is narrowed. */
  departmentId: Types.ObjectId | null;
  phases: PastApplicationPhaseDto[];
  outcome: PastApplicationOutcome;
  rejectedAt: PastApplicationPhase | null;
  hiringText: string | null;
  armamentText: string | null;
  notes: string | null;
  /** `YYYY-MM-DD`, typed at upload for the whole file; sorts and compares as text. */
  examinedOn: string | null;
  fileName: string;
  sheetRow: number;
  decisions: PastApplicationDecision[];
}

const schema = new Schema<PastApplicationDoc>(
  {
    contentHash: { type: String, required: true },
    fullName: { type: String, required: true },
    nameKey: { type: String, required: true },
    nameLookupKey: { type: String, required: true },
    jobTitle: { type: String, default: null },
    site: { type: String, default: null },
    branchId: { type: Schema.Types.ObjectId, default: null },
    departmentId: { type: Schema.Types.ObjectId, default: null },
    phases: {
      type: [
        new Schema<PastApplicationPhaseDto>(
          {
            phase: { type: String, enum: PAST_APPLICATION_PHASES, required: true },
            result: { type: String, enum: PAST_APPLICATION_PHASE_RESULTS, required: true },
            text: { type: String, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    outcome: { type: String, enum: PAST_APPLICATION_OUTCOMES, required: true },
    rejectedAt: { type: String, enum: [...PAST_APPLICATION_PHASES, null], default: null },
    hiringText: { type: String, default: null },
    armamentText: { type: String, default: null },
    notes: { type: String, default: null },
    examinedOn: { type: String, default: null },
    fileName: { type: String, required: true },
    sheetRow: { type: Number, required: true },
    decisions: {
      type: [
        new Schema<PastApplicationDecision>(
          {
            applicantId: { type: Schema.Types.ObjectId, required: true },
            samePerson: { type: Boolean, required: true },
            by: { type: Schema.Types.ObjectId, default: null },
            at: { type: Date, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    ...baseFields,
  },
  baseSchemaOptions,
);

schema.index({ nameLookupKey: 1 }, { name: 'ix_nameLookupKey' });
schema.index({ 'decisions.applicantId': 1 }, { name: 'ix_decisions_applicantId' });
schema.index({ outcome: 1, rejectedAt: 1 }, { name: 'ix_outcome_rejectedAt' });

export const PastApplicationModel = model<PastApplicationDoc>(
  'HrPastApplication',
  schema,
  'hr_past_applications',
);
