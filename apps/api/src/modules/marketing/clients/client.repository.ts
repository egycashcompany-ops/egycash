import { Types, type QueryFilter, type UpdateQuery } from 'mongoose';
import {
  MARKETING_CLIENT_CODE_DIGITS,
  MARKETING_CLIENT_CODE_PREFIX,
  MARKETING_CLIENT_MAX_LINKS,
  MARKETING_CLIENT_MAX_PAPERS,
  parseMarketingClientCode,
  type ClientSourceKey,
} from '@ecms/contracts';
import { BaseRepository } from '../../../shared/base/base.repository';
import { codeFloorFrom, highestCodePipeline } from '../../../shared/base/code-floor';
import { collectionReady } from '../../../shared/base/collection-ready';
import { type MarketingPaperSub } from '../shared/papers';
import {
  MarketingClientModel,
  type MarketingClientDoc,
  type MarketingClientLinkSub,
} from './client.model';

/** A list's last slot: while it is empty, the list is not full. */
const LAST_PAPER = `papers.${String(MARKETING_CLIENT_MAX_PAPERS - 1)}`;
const LAST_LINK = `links.${String(MARKETING_CLIENT_MAX_LINKS - 1)}`;

/** What a waiting row's suggestion shows of a client. */
export type ClientNaming = Pick<MarketingClientDoc, '_id' | 'code' | 'name' | 'nameKey' | '__v'>;

class MarketingClientRepository extends BaseRepository<MarketingClientDoc> {
  /** Awaited before every write: the unique indexes are what two racing writes meet. */
  readonly ensureCollection = collectionReady(MarketingClientModel);

  constructor() {
    super(MarketingClientModel, {}); // the whole company's, so no scope field
  }

  async nameIsTaken(nameKey: string, exceptId: string | undefined): Promise<boolean> {
    const others = exceptId === undefined ? {} : { _id: { $ne: new Types.ObjectId(exceptId) } };
    return this.exists({ nameKey, ...others });
  }

  /** The client a row of another list belongs to, if any. */
  async holderOf(link: { source: ClientSourceKey; sourceId: string }) {
    return this.findOne({
      links: {
        $elemMatch: { source: link.source, sourceId: new Types.ObjectId(link.sourceId) },
      },
    });
  }

  async idsWhere(any: Record<string, RegExp>[]): Promise<Types.ObjectId[]> {
    const rows = await this.model
      .find(this.baseFilter(undefined, { $or: any }))
      .select('_id')
      .lean<Pick<MarketingClientDoc, '_id'>[]>()
      .exec();
    return rows.map((row) => row._id);
  }

  /** Every link any client holds: the clients are few, and the waiting rows are what these leave. */
  async allLinks(): Promise<MarketingClientLinkSub[]> {
    const rows = await this.model
      .find(this.baseFilter(undefined, { 'links.0': { $exists: true } }))
      .select('links')
      .lean<Pick<MarketingClientDoc, 'links'>[]>()
      .exec();
    return rows.flatMap((row) => row.links);
  }

  /** The clients of these folded names, retired ones too, since a retired client keeps its name. */
  async activeByNameKeys(nameKeys: readonly string[]): Promise<ClientNaming[]> {
    if (nameKeys.length === 0) return [];
    return this.model
      .find(this.baseFilter(undefined, { nameKey: { $in: [...nameKeys] }, isActive: true }))
      .select('code name nameKey __v')
      .lean<ClientNaming[]>()
      .exec();
  }

  /** The number of the highest code ever given, 0 before the first: the counter's floor. */
  async highestCodeNumber(): Promise<number> {
    const rows = await this.model
      .aggregate<{ top?: unknown }>(
        highestCodePipeline(MARKETING_CLIENT_CODE_PREFIX, MARKETING_CLIENT_CODE_DIGITS),
      )
      .exec();
    return codeFloorFrom(rows, parseMarketingClientCode);
  }

  async pushPaper(id: string, version: number, paper: MarketingPaperSub, by: string) {
    return this.listWrite(
      id,
      version,
      { [LAST_PAPER]: { $exists: false } },
      { $push: { papers: paper } },
      by,
    );
  }

  async pullPaper(id: string, version: number, paperId: Types.ObjectId, by: string) {
    return this.listWrite(
      id,
      version,
      { 'papers.paperId': paperId },
      { $pull: { papers: { paperId } } },
      by,
    );
  }

  /** The unique index does not see one client holding a row twice, so the filter does. */
  async pushLink(id: string, version: number, link: MarketingClientLinkSub, by: string) {
    return this.listWrite(
      id,
      version,
      { [LAST_LINK]: { $exists: false }, links: { $not: { $elemMatch: link } } },
      { $push: { links: link } },
      by,
    );
  }

  async pullLink(id: string, version: number, link: MarketingClientLinkSub, by: string) {
    return this.listWrite(
      id,
      version,
      { links: { $elemMatch: link } },
      { $pull: { links: link } },
      by,
    );
  }

  /**
   * One write that holds the version the person saw and the list's bound in its filter, so a stale
   * view and a 21st paper are refused even when two adds race. It moves the version, since a paper
   * or a link is an edit of the client. Null when it matched nothing; the caller says why.
   */
  private async listWrite(
    id: string,
    version: number,
    condition: QueryFilter<MarketingClientDoc>,
    change: UpdateQuery<MarketingClientDoc>,
    by: string,
  ): Promise<MarketingClientDoc | null> {
    return this.model
      .findOneAndUpdate(
        this.baseFilter(undefined, {
          _id: new Types.ObjectId(id),
          __v: version,
          ...condition,
          ...this.writeConditions(),
        }),
        { ...change, $set: { updatedBy: new Types.ObjectId(by) }, $inc: { __v: 1 } },
        { returnDocument: 'after' },
      )
      .lean<MarketingClientDoc>()
      .exec();
  }
}

export const marketingClientRepository = new MarketingClientRepository();
