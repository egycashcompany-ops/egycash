// The follow-ups' data layer — the only place that reads or writes `executive_follow_ups`.
import { Types, type QueryFilter } from 'mongoose';
import { type ExecutiveFollowUpView, type Paginated } from '@ecms/contracts';
import { BaseRepository } from '../../../shared/base/base.repository';
import { ExecutiveFollowUpModel, type ExecutiveFollowUpDoc } from './follow-up.model';

const OPEN = { $in: ['notStarted', 'inProgress'] } as const;

/** One view of the register. Late is read against the day asked about, never stored. */
const viewFilter = (
  view: ExecutiveFollowUpView | undefined,
  today: string,
): QueryFilter<ExecutiveFollowUpDoc> => {
  if (view === undefined) return {};
  if (view === 'done') return { status: 'done' };
  if (view === 'open') return { status: OPEN } as QueryFilter<ExecutiveFollowUpDoc>;
  return { status: OPEN, dueOn: { $lt: today } } as QueryFilter<ExecutiveFollowUpDoc>;
};

class ExecutiveFollowUpRepository extends BaseRepository<ExecutiveFollowUpDoc> {
  constructor() {
    super(ExecutiveFollowUpModel);
  }

  /** Nearest day first, so what is late leads; finished work reads newest first. */
  async listPage(
    query: {
      view?: ExecutiveFollowUpView | undefined;
      departmentIds?: readonly string[] | undefined;
      page: number;
      pageSize: number;
    },
    today: string,
  ): Promise<Paginated<ExecutiveFollowUpDoc>> {
    const finished = query.view === 'done';
    return this.list({
      filter: {
        ...viewFilter(query.view, today),
        ...(query.departmentIds === undefined
          ? {}
          : { departmentId: { $in: query.departmentIds.map((id) => new Types.ObjectId(id)) } }),
      } as QueryFilter<ExecutiveFollowUpDoc>,
      page: query.page,
      pageSize: query.pageSize,
      sortBy: finished ? 'completedAt' : 'dueOn',
      sortDir: finished ? 'desc' : 'asc',
      sortableFields: ['dueOn', 'completedAt'],
    });
  }

  async countView(view: ExecutiveFollowUpView, today: string): Promise<number> {
    return this.model.countDocuments(this.baseFilter(undefined, viewFilter(view, today))).exec();
  }

  /** Open follow-ups that were made from an alert — which alerts already have somebody on them. */
  async openFromAlerts(): Promise<ExecutiveFollowUpDoc[]> {
    return this.model
      .find(
        this.baseFilter(undefined, {
          status: OPEN,
          source: { $ne: null },
        } as QueryFilter<ExecutiveFollowUpDoc>),
      )
      .limit(500)
      .lean<ExecutiveFollowUpDoc[]>()
      .exec();
  }
}

export const executiveFollowUpRepository = new ExecutiveFollowUpRepository();
