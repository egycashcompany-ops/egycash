// One run of the software check behind «البرمجيات والإصدارات» (/system/stack): the raw facts the
// worker gathered — latest releases, the advisories that match an installed version, support
// windows, which pairs a source answered for — never a verdict. The page computes its statuses at
// READ time from the newest run, the manifest bundled with the build and live probes, so a run
// can never go stale in a way that hides it (software-stack.logic.ts).
//
// One document per run, kept for SOFTWARE_STACK_HISTORY_DAYS by the TTL index; the page reads the
// newest. System-written, never edited, never soft-deleted — the `user_activity_days` shape, with
// no base fields. About 60 KB a run, so about 5 MB at the limit.
import { Schema, model, type Types } from 'mongoose';
import {
  ADVISORY_SEVERITIES,
  SOFTWARE_CHECK_SOURCES,
  SOFTWARE_ECOSYSTEMS,
  type SoftwareCheckSource,
} from '@ecms/contracts';
import {
  type AdvisoryFact,
  type EolFact,
  type LatestFact,
  type SourceTally,
  type WorkerProbeFacts,
} from './software-stack.logic';

export interface SoftwareStackCheckDoc {
  _id: Types.ObjectId;
  startedAt: Date;
  finishedAt: Date;
  /** Who asked with «فحص الآن»; null for the nightly run and the one after a deploy. */
  requestedBy: Types.ObjectId | null;
  /** The manifest the worker checked — compared with the bundled one to say "versions changed". */
  manifestHash: string;
  worker: WorkerProbeFacts;
  sources: Record<SoftwareCheckSource, SourceTally>;
  latest: LatestFact[];
  /** Only advisories that match an installed version. */
  advisories: AdvisoryFact[];
  /** `npm:express@4.22.3`, `pypi:Pillow@11.1.0` — the pairs an advisory source ANSWERED for. */
  checked: string[];
  eol: EolFact[];
  /** finishedAt + SOFTWARE_STACK_HISTORY_DAYS; the TTL index removes the run then. */
  expiresAt: Date;
}

const tallySchema = new Schema<SourceTally>(
  {
    asked: { type: Number, required: true },
    answered: { type: Number, required: true },
    failed: { type: Number, required: true },
    lastError: { type: String, default: null },
  },
  { _id: false },
);

const sourcesSchema = new Schema<Record<SoftwareCheckSource, SourceTally>>(
  Object.fromEntries(
    SOFTWARE_CHECK_SOURCES.map((source) => [source, { type: tallySchema, required: true }]),
  ),
  { _id: false },
);

const latestSchema = new Schema<LatestFact>(
  {
    ecosystem: { type: String, enum: SOFTWARE_ECOSYSTEMS, required: true },
    name: { type: String, required: true },
    version: { type: String, default: null },
    latestDeprecated: { type: Boolean, default: false },
    installedVersion: { type: String, default: null },
    installedDeprecated: { type: Boolean, default: false },
    yanked: { type: Boolean, default: false },
    error: { type: String, default: null },
  },
  { _id: false },
);

const advisorySchema = new Schema<AdvisoryFact>(
  {
    ecosystem: { type: String, enum: SOFTWARE_ECOSYSTEMS, required: true },
    package: { type: String, required: true },
    version: { type: String, required: true },
    id: { type: String, required: true, maxlength: 64 },
    aliases: { type: [String], default: [] },
    title: { type: String, default: '', maxlength: 300 },
    severity: { type: String, enum: ADVISORY_SEVERITIES, required: true },
    url: { type: String, default: null, maxlength: 500 },
    range: { type: String, default: null, maxlength: 300 },
    fixedIn: { type: [String], default: [] },
  },
  { _id: false },
);

const eolReleaseSchema = new Schema(
  {
    cycle: { type: String, required: true },
    eolFrom: { type: String, default: null },
    isEol: { type: Boolean, default: false },
    isLts: { type: Boolean, default: false },
    latest: { type: String, default: null },
  },
  { _id: false },
);

const eolSchema = new Schema<EolFact>(
  {
    product: { type: String, required: true },
    error: { type: String, default: null },
    releases: { type: [eolReleaseSchema], default: null },
  },
  { _id: false },
);

const workerSchema = new Schema<WorkerProbeFacts>(
  {
    node: { type: String, required: true },
    chromium: { type: String, default: null },
    chromiumConfigured: { type: Boolean, required: true },
    clamav: { type: String, default: null },
    clamavConfigured: { type: Boolean, required: true },
  },
  { _id: false },
);

const softwareStackCheckSchema = new Schema<SoftwareStackCheckDoc>(
  {
    startedAt: { type: Date, required: true },
    finishedAt: { type: Date, required: true },
    requestedBy: { type: Schema.Types.ObjectId, default: null },
    manifestHash: { type: String, required: true },
    worker: { type: workerSchema, required: true },
    sources: { type: sourcesSchema, required: true },
    latest: { type: [latestSchema], default: [] },
    advisories: { type: [advisorySchema], default: [] },
    checked: { type: [String], default: [] },
    eol: { type: [eolSchema], default: [] },
    expiresAt: { type: Date, required: true },
  },
  { strict: true, versionKey: false },
);
// The page's one read: the newest run.
softwareStackCheckSchema.index({ finishedAt: -1 }, { name: 'ix_finishedAt' });
softwareStackCheckSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, name: 'ttl_expiresAt' });

export const SoftwareStackCheckModel = model<SoftwareStackCheckDoc>(
  'SoftwareStackCheck',
  softwareStackCheckSchema,
  'software_stack_checks',
);
