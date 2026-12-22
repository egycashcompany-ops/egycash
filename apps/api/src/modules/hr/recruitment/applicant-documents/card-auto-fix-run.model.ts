// One run over every National-ID card image on applicants' files, tidying each one
// (`card-auto-fix-run.service.ts`).
//
// NOTHING HERE IS A SOURCE OF TRUTH ABOUT A CARD. The cards are files, and what was done to each one
// is in its own version history. This is bookkeeping about the work: where the walk has got to, what
// it found, and whether it is still going — so the page can show progress, a stop is heard, and a
// worker that died can be picked up where it left off. Deleting every run would cost nothing but
// the ability to say what had already been looked at; the next run skips those cards anyway,
// because each one carries the automatic cut's note.
import { Schema, model, type Types } from 'mongoose';
import { CARD_AUTO_FIX_RUN_STATUSES, type CardAutoFixRunStatus } from '@ecms/contracts';
import {
  baseFields,
  baseSchemaOptions,
  type BaseDocFields,
} from '../../../../shared/base/base.model';

export interface CardAutoFixCounts {
  checked: number;
  fixed: number;
  alreadyFine: number;
  alreadyDone: number;
  notFound: number;
  failed: number;
  notWhole: number;
}

export interface CardAutoFixRunDoc extends BaseDocFields {
  status: CardAutoFixRunStatus;
  stopReason: 'byUser' | 'readerDown' | 'readerNotSetUp' | null;
  /** Card images there were when the run started: progress needs a denominator that holds still. */
  total: number;
  /** The file group the walk got to. Files are walked by group, so a new version never comes round twice. */
  cursor: Types.ObjectId | null;
  counts: CardAutoFixCounts;
  startedBy: Types.ObjectId | null;
  startedAt: Date;
  finishedAt: Date | null;
  /** Moved on every card. A running run that has not moved for long has lost its worker. */
  heartbeatAt: Date;
  /** Held by the job working on the run, so a duplicate job never works on it at the same time. */
  leaseUntil: Date | null;
}

const countsSchema = new Schema<CardAutoFixCounts>(
  {
    checked: { type: Number, required: true, default: 0 },
    fixed: { type: Number, required: true, default: 0 },
    alreadyFine: { type: Number, required: true, default: 0 },
    alreadyDone: { type: Number, required: true, default: 0 },
    notFound: { type: Number, required: true, default: 0 },
    failed: { type: Number, required: true, default: 0 },
    notWhole: { type: Number, required: true, default: 0 },
  },
  { _id: false },
);

const runSchema = new Schema<CardAutoFixRunDoc>(
  {
    status: { type: String, enum: CARD_AUTO_FIX_RUN_STATUSES, required: true },
    stopReason: {
      type: String,
      enum: ['byUser', 'readerDown', 'readerNotSetUp', null],
      default: null,
    },
    total: { type: Number, required: true },
    cursor: { type: Schema.Types.ObjectId, default: null },
    counts: { type: countsSchema, required: true, default: () => ({}) },
    startedBy: { type: Schema.Types.ObjectId, default: null },
    startedAt: { type: Date, required: true },
    finishedAt: { type: Date, default: null },
    heartbeatAt: { type: Date, required: true },
    leaseUntil: { type: Date, default: null },
    ...baseFields,
  },
  baseSchemaOptions,
);

// The newest run is what the page shows.
runSchema.index({ startedAt: -1 }, { name: 'ix_startedAt' });
// ONE run at a time: two people pressing «fix all» together get the same run, not two walks over
// the same cards racing each other to file the same cut twice.
runSchema.index(
  { status: 1 },
  { name: 'ux_one_running', unique: true, partialFilterExpression: { status: 'running' } },
);

export const CardAutoFixRunModel = model<CardAutoFixRunDoc>(
  'HrCardAutoFixRun',
  runSchema,
  'hr_card_auto_fix_runs',
);
