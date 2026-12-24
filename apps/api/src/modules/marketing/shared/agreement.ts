// What a contract and an annex have in common (docs/12-planning/marketing-module-design.md §5.5, §7):
// the state they are in, who submitted them, the chain they were submitted on and its rounds, the papers
// and the signed copy, and the number they became active in. Each adds its own terms.
//
// EVERY WRITE HOLDS THE VERSION it was judged at, and moves it. A price table's save moves its document's
// too, so whoever submits, decides or signs does it on exactly what they saw.
import { Schema, Types, type ClientSession, type Model, type UpdateQuery } from 'mongoose';
import {
  MARKETING_AGREEMENT_STATUSES,
  MARKETING_CONTRACT_MAX_PAPERS,
  MARKETING_ROUND_ENDINGS,
  type ApprovalStep,
  type MarketingAgreementStatus,
  type MarketingRoundEnding,
} from '@ecms/contracts';
import { approvalPinFields } from '../../../platform/approvals';
import {
  ApprovalHostRepository,
  approvalEntrySchema,
  approvalRoundSchemaOf,
  type ApprovalEntrySub,
  type ApprovalHostDoc,
  type ApprovalRoundSub,
  type ChainRead,
} from '../../../platform/approval-hosts';
import { collectionReady } from '../../../shared/base/collection-ready';
import { type ScopeSelector } from '../../../shared/types';
import { paperFields, type MarketingPaperSub } from './papers';

/** A paper of a contract or an annex. The signed copy is one of them, and is of no kind of the list. */
export interface MarketingAgreementPaperSub extends Omit<MarketingPaperSub, 'kindId'> {
  kindId: Types.ObjectId | null;
  isSignedCopy: boolean;
}

export interface AgreementDoc extends ApprovalHostDoc {
  status: MarketingAgreementStatus;
  signedOn: string | null;
  papers: MarketingAgreementPaperSub[];
  /** The last submission: who may not decide it, and since when its prices are open to approvers. */
  submittedByUserId: Types.ObjectId | null;
  submittedByName: string | null;
  submittedAt: Date | null;
  approvalWorkflowId: Types.ObjectId | null;
  approvalChainShape: ApprovalStep[];
  approvalRounds: ApprovalRoundSub<MarketingRoundEnding>[];
  /** The order documents became active in, from one counter; null until it does. */
  activationNo: number | null;
  /** Signed before the system, and entered without the chain (§7.2). */
  registered: boolean;
}

const agreementPaperSchema = new Schema<MarketingAgreementPaperSub>(
  {
    ...paperFields,
    kindId: { type: Schema.Types.ObjectId, default: null },
    isSignedCopy: { type: Boolean, required: true, default: false },
  },
  { _id: false },
);

/** Spread into both schemas, as `baseFields` is. */
export const agreementFields = {
  status: {
    type: String,
    required: true,
    enum: [...MARKETING_AGREEMENT_STATUSES],
    default: 'draft' as const,
  },
  signedOn: { type: String, default: null },
  papers: { type: [agreementPaperSchema], required: true, default: [] },
  submittedByUserId: { type: Schema.Types.ObjectId, default: null },
  submittedByName: { type: String, default: null },
  submittedAt: { type: Date, default: null },
  ...approvalPinFields,
  approvalSteps: { type: [approvalEntrySchema], required: true, default: [] },
  approvalRounds: {
    type: [approvalRoundSchemaOf(MARKETING_ROUND_ENDINGS)],
    required: true,
    default: [],
  },
  activationNo: { type: Number, default: null },
  registered: { type: Boolean, required: true, default: false },
};

/** The writes of a chain take a scope; these documents belong to the whole company. */
const wholeCompany = (userId: string): ScopeSelector => ({
  scope: 'organization',
  userId,
  branchId: null,
  departmentId: null,
  sectionId: null,
});

/** A list's last slot: while it is empty, the list is not full. */
const LAST_PAPER = `papers.${String(MARKETING_CONTRACT_MAX_PAPERS - 1)}`;

export abstract class AgreementRepository<
  D extends AgreementDoc,
> extends ApprovalHostRepository<D> {
  /** Awaited before a write: a unique index is what two racing writes meet. */
  readonly ensureCollection: () => Promise<void>;

  /** The states that hold a round: one being decided, and one approved, which a reopening files. */
  protected readonly awaitingDecision: readonly D['status'][] = ['underApproval', 'approved'];

  constructor(agreements: Model<D>) {
    super(agreements, {}); // the whole company's, so no scope field
    this.ensureCollection = collectionReady(agreements);
  }

  /** The document as it stands inside a transaction. */
  async getIn(id: string, session: ClientSession): Promise<D | null> {
    return this.model.findOne(this.idFilter(id)).session(session).lean<D>().exec();
  }

  /** A decision that leaves the round open, or completes it. Null when the document has moved. */
  async appendDecision(
    id: string,
    read: ChainRead,
    change: { set: Partial<AgreementDoc>; entries: readonly ApprovalEntrySub[] },
    by: string,
  ): Promise<D | null> {
    return this.appendToRound(id, read, change, by, wholeCompany(by));
  }

  /** A round filed with the way it ended, and the document a draft again. Null when it has moved. */
  async endRound(
    id: string,
    read: ChainRead,
    change: { set: Partial<AgreementDoc>; round: ApprovalRoundSub<MarketingRoundEnding> },
    by: string,
  ): Promise<D | null> {
    return this.archiveAndSet(id, read, change, by, wholeCompany(by));
  }

  /** The document becomes active with its signed copy, in one write. */
  async activate(
    id: string,
    version: number,
    change: { set: Partial<AgreementDoc>; paper: MarketingAgreementPaperSub },
    by: string,
    session: ClientSession,
  ): Promise<D | null> {
    return this.write(
      id,
      version,
      {},
      { $set: change.set, $push: { papers: change.paper } },
      by,
      session,
    );
  }

  /** A draft whose price table is being saved: its version moves with the table's. */
  async touchDraft(id: string, by: string, session: ClientSession): Promise<D | null> {
    return this.model
      .findOneAndUpdate(
        { ...this.idFilter(id), status: 'draft' },
        { $set: { updatedBy: new Types.ObjectId(by) }, $inc: { __v: 1 } } as UpdateQuery<D>,
        { returnDocument: 'after', session },
      )
      .lean<D>()
      .exec();
  }

  /** A draft taken away, at the version its person saw. Null when it has moved. */
  async deleteDraft(
    id: string,
    version: number,
    by: string,
    session: ClientSession,
  ): Promise<D | null> {
    return this.write(
      id,
      version,
      { status: 'draft' },
      { $set: { isDeleted: true, deletedAt: new Date(), deletedBy: new Types.ObjectId(by) } },
      by,
      session,
    );
  }

  async pushPaper(id: string, version: number, paper: MarketingPaperSub, by: string) {
    return this.write(
      id,
      version,
      { [LAST_PAPER]: { $exists: false } },
      { $push: { papers: { ...paper, isSignedCopy: false } } },
      by,
    );
  }

  async pullPaper(id: string, version: number, paperId: Types.ObjectId, by: string) {
    return this.write(
      id,
      version,
      { 'papers.paperId': paperId },
      { $pull: { papers: { paperId } } },
      by,
    );
  }

  /** Those waiting on their chain, the longest wait first. */
  async underApproval(limit: number): Promise<D[]> {
    return this.model
      .find(this.live({ status: 'underApproval' }))
      .sort({ submittedAt: 1, _id: 1 })
      .limit(limit)
      .lean<D[]>()
      .exec();
  }

  /** The last number a document of this kind became active in, 0 before the first. */
  async highestActivationNo(): Promise<number> {
    const last = await this.model
      .findOne({ activationNo: { $ne: null } } as object)
      .sort({ activationNo: -1 })
      .select('activationNo')
      .lean<Pick<AgreementDoc, 'activationNo'>>()
      .exec();
    return last?.activationNo ?? 0;
  }

  /** `baseFilter` for a filter whose paths a generic document type cannot be checked against. */
  protected live(filter: Record<string, unknown>) {
    return this.baseFilter(undefined, filter as Parameters<typeof this.baseFilter>[1]);
  }

  private idFilter(id: string) {
    return { _id: new Types.ObjectId(id), isDeleted: false } as ReturnType<typeof this.baseFilter>;
  }

  private async write(
    id: string,
    version: number,
    condition: Record<string, unknown>,
    change: Record<string, object>,
    by: string,
    session?: ClientSession,
  ): Promise<D | null> {
    return this.model
      .findOneAndUpdate(
        this.live({ _id: new Types.ObjectId(id), __v: version, ...condition }),
        {
          ...change,
          $set: { ...change.$set, updatedBy: new Types.ObjectId(by) },
          $inc: { __v: 1 },
        } as unknown as UpdateQuery<D>,
        { returnDocument: 'after', session: session ?? null },
      )
      .lean<D>()
      .exec();
  }
}
