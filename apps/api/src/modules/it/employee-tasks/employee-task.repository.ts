// Data access for «مهمات الموظفين» (design §5.1, §5.4, §6, §7.1) — the read rule, the board, and the
// three writes that leave the task's version alone: an image linked, an image removed, a comment
// counted.
//
// THE READ RULE IS A UNION. The base repository applies ONE selector, `own` or hierarchical; a
// task is readable when ANY of these holds — the caller created it or is one of its assignees
// (`own`, with `hasAssignees`), an assignee sits inside their view key's scope, or inside their
// assign key's scope. With a single selector, a department manager whose view key comes from the
// module's own role at `own` (§15) would not see a section head's task, and a creator whose assign key is
// wider than `own` would lose sight of their own tasks. So the `$or` is built here, each part from
// the base repository's own `scopeFilter` over `assignees.branchId` / `.departmentId` /
// `.sectionId` — one field each, so a match always comes from one assignee.
import { Types, type ClientSession, type QueryFilter, type UpdateQuery } from 'mongoose';
import {
  IT_EMPLOYEE_TASK_ASSIGN,
  IT_EMPLOYEE_TASK_BOARD_MAX,
  IT_EMPLOYEE_TASK_CLOSED_STATUSES,
  IT_EMPLOYEE_TASK_STATUSES,
  IT_EMPLOYEE_TASK_VIEW,
  type ItEmployeeTaskStatus,
  type ListItEmployeeTasksQuery,
  type Paginated,
} from '@ecms/contracts';
import { BaseRepository } from '../../../shared/base/base.repository';
import { scopeOf, scopeSelector, type AuthContext } from '../../../shared/types';
import { collectionReady } from '../mobile-lines/ensure-collection';
import {
  ItEmployeeTaskEventModel,
  ItEmployeeTaskModel,
  type ItEmployeeTaskDoc,
  type ItEmployeeTaskEventDoc,
  type ItEmployeeTaskImageSub,
} from './employee-task.model';

type TaskFilter = QueryFilter<ItEmployeeTaskDoc>;

const CLOSED: readonly string[] = IT_EMPLOYEE_TASK_CLOSED_STATUSES;

const oid = (id: string): Types.ObjectId => new Types.ObjectId(id);

/** A search, literally — the reader's text is never a pattern. */
const literal = (text: string): RegExp =>
  new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

/** The board's cards and its per-column counts. */
export interface BoardRead {
  cards: ItEmployeeTaskDoc[];
  counts: Record<ItEmployeeTaskStatus, number>;
}

class ItEmployeeTaskRepository extends BaseRepository<ItEmployeeTaskDoc> {
  /** Production runs without `autoIndex`: the unique indexes exist before the first write. */
  readonly ensureCollection = collectionReady(ItEmployeeTaskModel);

  constructor() {
    super(ItEmployeeTaskModel, {
      branchField: 'assignees.branchId',
      departmentField: 'assignees.departmentId',
      sectionField: 'assignees.sectionId',
      // `own` also matches the tasks the caller is an assignee of.
      hasAssignees: true,
    });
  }

  /**
   * The read rule (§5.1) as one filter: `own` OR the view key's scope OR the assign key's scope,
   * each key counted only when held above `own`. An organization-wide part reads everything, so it
   * answers alone. The command bar's branch narrows a read here as it narrows every other list.
   */
  readRule(ctx: AuthContext): TaskFilter {
    const parts: TaskFilter[] = [
      this.scopeFilter({
        scope: 'own',
        userId: ctx.userId,
        branchId: ctx.branchId,
        departmentId: ctx.departmentId,
        sectionId: ctx.sectionId,
      }),
    ];
    for (const key of [IT_EMPLOYEE_TASK_VIEW, IT_EMPLOYEE_TASK_ASSIGN]) {
      const held = scopeOf(ctx, key);
      if (held === undefined || held === 'own') continue;
      const part = this.scopeFilter(scopeSelector(ctx, key));
      if (Object.keys(part).length === 0) return {};
      parts.push(part);
    }
    return parts.length === 1 ? (parts[0] as TaskFilter) : { $or: parts };
  }

  /** Live, readable, and `extra` — the clauses ANDed, the empty ones dropped. */
  private readable(ctx: AuthContext, ...extra: TaskFilter[]): TaskFilter {
    const clauses = [{ isDeleted: false } as TaskFilter, this.readRule(ctx), ...extra].filter(
      (clause) => Object.keys(clause).length > 0,
    );
    return clauses.length === 1 ? (clauses[0] as TaskFilter) : { $and: clauses };
  }

  /** One task the caller may open, or null — missing, deleted and unreadable are one answer. */
  async findReadable(
    id: string,
    ctx: AuthContext,
    session?: ClientSession,
  ): Promise<ItEmployeeTaskDoc | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return this.model
      .findOne(this.readable(ctx, { _id: oid(id) }))
      .session(session ?? null)
      .lean<ItEmployeeTaskDoc>()
      .exec();
  }

  /**
   * Everyone on an open task — its assignees and its creator — company-wide, as login ids. Who keeps
   * the page's key while the task is open (`employee-task-grants.ts`); nobody is shown them.
   */
  async peopleOnOpenTasks(): Promise<string[]> {
    const open = { isDeleted: false, status: { $nin: [...CLOSED] } } as TaskFilter;
    const [assignees, creators] = await Promise.all([
      this.model.distinct('assignees.userId', open).exec(),
      this.model.distinct('createdBy', open).exec(),
    ]);
    return [...new Set([...assignees, ...creators].filter((id) => id !== null).map(String))];
  }

  /**
   * Whether the caller can read at least one task this person created, is an assignee of, or
   * commented on — the photo route asks (§13.2). The read rule (§5.1) as one existence query; only
   * when that finds none, one aggregation over the person's comments, so that a stand-in manager's
   * or a removed assignee's comment shows their face too.
   */
  async hasReadableTaskWith(ctx: AuthContext, userId: string): Promise<boolean> {
    if (!Types.ObjectId.isValid(userId)) return false;
    const person = oid(userId);
    const found = await this.model
      .exists(this.readable(ctx, { $or: [{ createdBy: person }, { 'assignees.userId': person }] }))
      .exec();
    if (found !== null) return true;
    const commentedOn = await ItEmployeeTaskEventModel.aggregate<{ _id: Types.ObjectId }>([
      { $match: { actorUserId: person, type: 'commented', isDeleted: false } },
      { $group: { _id: '$subjectId' } },
      {
        $lookup: {
          from: this.model.collection.name,
          let: { task: '$_id' },
          pipeline: [
            { $match: { $expr: { $eq: ['$_id', '$$task'] } } },
            { $match: this.readable(ctx) },
            { $limit: 1 },
            { $project: { _id: 1 } },
          ],
          as: 'readable',
        },
      },
      { $match: { 'readable.0': { $exists: true } } },
      { $limit: 1 },
    ]).exec();
    return commentedOn.length > 0;
  }

  /**
   * The task this creator's request id already made — over every row, as the unique index counts
   * them: the id is that task's, whatever has happened to it since.
   */
  async findByCreatorRequest(
    userId: string,
    clientRequestId: string,
  ): Promise<ItEmployeeTaskDoc | null> {
    return this.model
      .findOne({ createdBy: oid(userId), clientRequestId })
      .lean<ItEmployeeTaskDoc>()
      .exec();
  }

  /**
   * The board (§7.1): the open tasks first, then those confirmed since `doneSince` (every age when
   * searching), then — when asked — the cancelled; each group newest activity first, at most
   * `IT_EMPLOYEE_TASK_BOARD_MAX` cards in all. The counts come from their own count under the same
   * rule and filters, so they stay right when the cards are truncated.
   */
  async board(
    ctx: AuthContext,
    query: ListItEmployeeTasksQuery,
    doneSince: Date,
  ): Promise<BoardRead> {
    const filters: TaskFilter[] = [];
    const me = oid(ctx.userId);
    if (query.view === 'assignedToMe') filters.push({ 'assignees.userId': me });
    if (query.view === 'createdByMe') filters.push({ createdBy: me });
    if (query.programId !== undefined) filters.push({ 'program.id': oid(query.programId) });
    if (query.assigneeUserId !== undefined) {
      filters.push({ 'assignees.userId': oid(query.assigneeUserId) });
    }
    const searching = query.search !== undefined && query.search !== '';
    if (searching) {
      const pattern = literal(query.search ?? '');
      filters.push({ $or: [{ title: pattern }, { code: pattern }] });
    }
    const groups: TaskFilter[] = [
      { status: { $nin: [...CLOSED] } } as TaskFilter,
      searching
        ? { status: 'confirmed' }
        : { status: 'confirmed', confirmedAt: { $gte: doneSince } },
      ...(query.includeCancelled === true ? [{ status: 'cancelled' } as TaskFilter] : []),
    ];

    const cards: ItEmployeeTaskDoc[] = [];
    for (const group of groups) {
      const room = IT_EMPLOYEE_TASK_BOARD_MAX - cards.length;
      if (room <= 0) break;
      cards.push(
        ...(await this.model
          .find(this.readable(ctx, ...filters, group))
          // Slim cards: no description.
          .select({ description: 0 })
          .sort({ lastActivityAt: -1, _id: -1 })
          .limit(room)
          .lean<ItEmployeeTaskDoc[]>()
          .exec()),
      );
    }

    const rows = await this.model
      .aggregate<{ _id: ItEmployeeTaskStatus; count: number }>([
        { $match: this.readable(ctx, ...filters, { $or: groups }) },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ])
      .exec();
    const counts = Object.fromEntries(
      IT_EMPLOYEE_TASK_STATUSES.map((status) => [status, 0]),
    ) as Record<ItEmployeeTaskStatus, number>;
    for (const row of rows) counts[row._id] = row.count;
    return { cards, counts };
  }

  /**
   * Link one image in ONE conditional `$push` — only if the task is open, this `clientFileId` is
   * not there yet, and the post (or that comment) holds fewer than `cap` images, every one ever
   * added counted. The version is left alone, so an image never makes an edit stale. Null when a
   * condition failed: the caller withdraws the stored file and re-reads to learn which.
   */
  async pushImage(
    id: string,
    image: ItEmployeeTaskImageSub,
    cap: number,
  ): Promise<ItEmployeeTaskDoc | null> {
    const filter = {
      _id: oid(id),
      isDeleted: false,
      status: { $nin: [...CLOSED] },
      'images.clientFileId': { $ne: image.clientFileId },
      $expr: {
        $lt: [
          {
            $size: {
              $filter: {
                input: { $ifNull: ['$images', []] },
                as: 'image',
                cond: { $eq: [{ $ifNull: ['$$image.commentId', null] }, image.commentId] },
              },
            },
          },
          cap,
        ],
      },
    } as TaskFilter;
    return this.model
      .findOneAndUpdate(
        filter,
        {
          $push: { images: image },
          $set: { lastActivityAt: image.uploadedAt },
        } as UpdateQuery<ItEmployeeTaskDoc>,
        { returnDocument: 'after' },
      )
      .lean<ItEmployeeTaskDoc>()
      .exec();
  }

  /**
   * Mark one live image removed, in one conditional update that leaves the version alone. With
   * `openOnly` (a remover who is not a manager) the task must still be open at the moment of the
   * write. Null when nothing matched.
   */
  async markImageRemoved(
    id: string,
    fileId: string,
    by: string,
    at: Date,
    options: { openOnly: boolean; session: ClientSession },
  ): Promise<ItEmployeeTaskDoc | null> {
    return this.model
      .findOneAndUpdate(
        {
          _id: oid(id),
          isDeleted: false,
          images: { $elemMatch: { fileId: oid(fileId), removedAt: null } },
          ...(options.openOnly ? { status: { $nin: [...CLOSED] } } : {}),
        } as TaskFilter,
        {
          $set: { 'images.$.removedAt': at, 'images.$.removedBy': oid(by) },
        } as UpdateQuery<ItEmployeeTaskDoc>,
        { returnDocument: 'after', session: options.session },
      )
      .lean<ItEmployeeTaskDoc>()
      .exec();
  }

  /**
   * A comment's half of the task (§5.4): `commentCount` and `lastActivityAt`, ONLY while the task is
   * open, and without touching the version. False when the task closed in the meantime — the
   * comment is then refused and its row rolls back with the transaction.
   */
  async countComment(id: string, at: Date, session: ClientSession): Promise<boolean> {
    const result = await this.model
      .updateOne(
        { _id: oid(id), isDeleted: false, status: { $nin: [...CLOSED] } } as TaskFilter,
        { $inc: { commentCount: 1 }, $set: { lastActivityAt: at } },
        { session },
      )
      .exec();
    return result.matchedCount === 1;
  }
}

export const itEmployeeTaskRepository = new ItEmployeeTaskRepository();

/** The thread: append-only, like every IT timeline — no update, no delete. */
class ItEmployeeTaskEventRepository extends BaseRepository<ItEmployeeTaskEventDoc> {
  /** The partial unique index on a comment's request id exists before the first comment. */
  readonly ensureCollection = collectionReady(ItEmployeeTaskEventModel);

  constructor() {
    super(ItEmployeeTaskEventModel);
  }

  async append(
    entry: Partial<ItEmployeeTaskEventDoc>,
    options: { by: string | null; session?: ClientSession | undefined },
  ): Promise<ItEmployeeTaskEventDoc> {
    return this.create(entry, options);
  }

  /** One comment of this task, or null — a comment id of another task is not one of these. */
  async findComment(taskId: string, commentId: string): Promise<ItEmployeeTaskEventDoc | null> {
    if (!Types.ObjectId.isValid(commentId)) return null;
    return this.model
      .findOne({ _id: oid(commentId), subjectId: oid(taskId), type: 'commented', isDeleted: false })
      .lean<ItEmployeeTaskEventDoc>()
      .exec();
  }

  /** The comment this author's request id already made on this task. */
  async findByRequest(
    taskId: string,
    actorUserId: string,
    clientRequestId: string,
  ): Promise<ItEmployeeTaskEventDoc | null> {
    return this.model
      .findOne({ subjectId: oid(taskId), actorUserId: oid(actorUserId), clientRequestId })
      .lean<ItEmployeeTaskEventDoc>()
      .exec();
  }

  /** The thread, oldest first. */
  async listForTask(
    taskId: string,
    page: { page: number; pageSize: number },
  ): Promise<Paginated<ItEmployeeTaskEventDoc>> {
    return this.list({
      filter: { subjectId: oid(taskId) },
      page: page.page,
      pageSize: page.pageSize,
      sortBy: 'at',
      sortDir: 'asc',
      sortableFields: ['at'],
    });
  }
}

export const itEmployeeTaskEventRepository = new ItEmployeeTaskEventRepository();
