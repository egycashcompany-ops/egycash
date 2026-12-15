// «المواقف الأمنية» reads (SEC-5b, design §3.5, §8).
//
// Branch-scoped on the denormalized branch, as every register in this module is. The period filter
// reads `occurredAt` and not `createdAt`: the report counts incidents, so an incident written up
// the next morning belongs to the night it happened.
import { Types, type QueryFilter } from 'mongoose';
import { ymdToUtcDate, type Paginated } from '@ecms/contracts';
import { BaseRepository } from '../../../shared/base/base.repository';
import { type ScopeSelector } from '../../../shared/types';
import { registerSearchPattern } from '../../../shared/utils/register-search';
import {
  SecurityIncidentModel,
  unsettledIncidentFilter,
  type SecurityIncidentDoc,
} from './incident.model';

/**
 * A Cairo-day window as instants, inclusive at both ends.
 *
 * `to` becomes the START of the day after, so an incident at 23:40 on the last day of the period is
 * inside it — a window that stopped at midnight would drop the evening of every closing day, which
 * is exactly when incidents happen.
 */
const window = (from?: string, to?: string): Record<string, Date> | undefined => {
  if (from === undefined && to === undefined) return undefined;
  const DAY_MS = 24 * 60 * 60 * 1000;
  return {
    ...(from === undefined ? {} : { $gte: ymdToUtcDate(from) }),
    ...(to === undefined ? {} : { $lt: new Date(ymdToUtcDate(to).getTime() + DAY_MS) }),
  };
};

class SecurityIncidentRepository extends BaseRepository<SecurityIncidentDoc> {
  constructor() {
    super(SecurityIncidentModel, { branchField: 'branchId' });
  }

  private filterOf(query: {
    search?: string | undefined;
    branchId?: string | undefined;
    kind?: string | undefined;
    status?: string | undefined;
    from?: string | undefined;
    to?: string | undefined;
  }): QueryFilter<SecurityIncidentDoc> {
    const when = window(query.from, query.to);
    // The register rule, as the weapon and professional-licence registers: the text literally, a
    // digit in any of its three sets; nothing left to match is no filter (DB review 2026-12).
    const pattern = query.search === undefined ? null : registerSearchPattern(query.search);
    return {
      ...(query.branchId === undefined ? {} : { branchId: new Types.ObjectId(query.branchId) }),
      ...(query.kind === undefined ? {} : { kind: query.kind }),
      ...(query.status === undefined ? {} : { status: query.status }),
      ...(when === undefined ? {} : { occurredAt: when }),
      ...(pattern === null ? {} : { description: pattern }),
    } as QueryFilter<SecurityIncidentDoc>;
  }

  async listPage(
    query: {
      page: number;
      pageSize: number;
      search?: string | undefined;
      branchId?: string | undefined;
      kind?: string | undefined;
      status?: string | undefined;
      from?: string | undefined;
      to?: string | undefined;
      sortBy?: string | undefined;
      sortDir?: 'asc' | 'desc' | undefined;
    },
    scope: ScopeSelector,
  ): Promise<Paginated<SecurityIncidentDoc>> {
    return this.list({
      filter: this.filterOf(query),
      page: query.page,
      pageSize: query.pageSize,
      scope,
      ...(query.sortBy === undefined ? {} : { sortBy: query.sortBy }),
      ...(query.sortDir === undefined ? {} : { sortDir: query.sortDir }),
      sortableFields: ['serial', 'occurredAt', 'status', 'createdAt'],
    });
  }

  /** «إجمالى عدد المواقف الأمنية» over a period — the seventh report (§8). */
  async countOverPeriod(
    from: string | undefined,
    to: string | undefined,
    scope: ScopeSelector,
    branchId?: string,
  ): Promise<number> {
    return this.model
      .countDocuments(this.baseFilter(scope, this.filterOf({ from, to, branchId })))
      .exec();
  }

  /**
   * How many are open or under review — what a supervisor's screen leads with.
   *
   * The status predicate is `ix_incident_open`'s own filter (`unsettledIncidentFilter`), which is
   * what lets the server count a branch's from that index — the unsettled rows only — instead of
   * walking every incident the branch ever filed.
   */
  async countUnsettled(scope: ScopeSelector, branchId?: string): Promise<number> {
    return this.model
      .countDocuments(
        this.baseFilter(scope, {
          // The register's own `branchId` filter, which the scope beside it can only narrow.
          ...(branchId === undefined ? {} : { branchId: new Types.ObjectId(branchId) }),
          ...unsettledIncidentFilter(),
        }),
      )
      .exec();
  }
}

export const securityIncidentRepository = new SecurityIncidentRepository();
