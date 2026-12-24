// «تعيين المناطق» (design §5.4): one bank's branches with the pricing area of each, and a save of many
// at once. The branches are Operations', read whole through the `platform/clients` seam and merged
// here with their areas, so no query crosses modules. It suggests an area where a branch's own area
// text names one, and sets nothing by itself.
import {
  type ListMarketingBranchAreasQuery,
  type MarketingBranchAreaBankDto,
  type MarketingBranchAreaDto,
  type MarketingBranchAreasMeta,
  type PageMeta,
  type SaveMarketingBranchAreas,
} from '@ecms/contracts';
import { auditService } from '../../../platform/audit';
import {
  clientSourceBranches,
  clientSourceRows,
  type ClientSourceBranch,
} from '../../../platform/clients';
import { unitOfWork } from '../../../platform/kernel/unit-of-work';
import { isDuplicateWrite } from '../../../shared/base/master-data';
import { NotFoundError, StaleDocumentError } from '../../../shared/errors';
import { type AuthContext } from '../../../shared/types';
import { marketingAreas } from '../lists';
import { searchMatcher } from '../shared/name-search';
import {
  movedAreasRefusal,
  sourceUnavailableRefusal,
  unknownSourceRowRefusal,
} from '../shared/refusals';
import { marketingBranchAreaRepository as repository } from './branch-area.repository';

const SOURCE = 'operationsBank';

/** The audited bank — its id is Operations'. A LITERAL pair, for the realtime registry's scan. */
const branchAreasRef = (bankId: string) => ({
  moduleId: 'marketing',
  entityType: 'branchAreas',
  entityId: bankId,
});

/** Arabic order, and «فرع 2» before «فرع 10». */
const collator = new Intl.Collator('ar', { numeric: true });

const branchesOf = async (bankId: string): Promise<ClientSourceBranch[]> => {
  const branches = await clientSourceBranches(SOURCE, bankId);
  if (branches === null) throw sourceUnavailableRefusal(SOURCE);
  return branches;
};

class MarketingBranchAreaService {
  async banks(): Promise<MarketingBranchAreaBankDto[]> {
    const rows = await clientSourceRows(SOURCE);
    if (rows === null) throw sourceUnavailableRefusal(SOURCE);
    return rows.map(({ id, name, isActive }) => ({ id, name, isActive }));
  }

  async list(
    bankId: string,
    query: ListMarketingBranchAreasQuery,
  ): Promise<{ items: MarketingBranchAreaDto[]; meta: PageMeta & MarketingBranchAreasMeta }> {
    const wanted = bankId.toLowerCase();
    const [banks, branches] = await Promise.all([this.banks(), branchesOf(wanted)]);
    if (!banks.some((bank) => bank.id === wanted)) throw new NotFoundError('no such bank');
    const areaOf = await repository.areasOf(branches.map((branch) => branch.id));
    const current = (branch: ClientSourceBranch) => areaOf.get(branch.id) ?? null;

    const matches = searchMatcher(query.search);
    const areaId = query.areaId?.toLowerCase();
    const found = branches.filter(
      (branch) =>
        (query.state === undefined || (query.state === 'set') === (current(branch) !== null)) &&
        (areaId === undefined || current(branch) === areaId) &&
        matches([branch.name, branch.code, branch.areaText]),
    );
    const by = query.sortBy === 'code' ? 'code' : 'name';
    const direction = query.sortDir === 'asc' ? 1 : -1;
    found.sort((a, b) => direction * (collator.compare(a[by], b[by]) || a.id.localeCompare(b.id)));
    const page = found.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);

    const [names, suggest] = await Promise.all([
      marketingAreas.names(page.map(current).filter((id) => id !== null)),
      this.suggester(page.some((branch) => current(branch) === null)),
    ]);
    return {
      items: page.map((branch) => {
        const id = current(branch);
        return {
          branchId: branch.id,
          name: branch.name,
          code: branch.code,
          areaText: branch.areaText,
          isActive: branch.isActive,
          areaId: id,
          areaName: id === null ? null : (names.get(id) ?? null),
          suggestion: id === null ? suggest(branch.areaText) : null,
        };
      }),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        totalItems: found.length,
        totalPages: Math.max(1, Math.ceil(found.length / query.pageSize)),
        unset: branches.filter((branch) => current(branch) === null).length,
      },
    };
  }

  /**
   * All or nothing: when any branch has another area than the person saw, nothing is saved and they
   * are told to look again.
   */
  async save(bankId: string, input: SaveMarketingBranchAreas, ctx: AuthContext): Promise<number> {
    const changes = input.changes.map((change) => ({
      branchId: change.branchId.toLowerCase(),
      seenAreaId: change.seenAreaId?.toLowerCase() ?? null,
      areaId: change.areaId?.toLowerCase() ?? null,
    }));
    const wanted = bankId.toLowerCase();
    const branches = new Map((await branchesOf(wanted)).map((branch) => [branch.id, branch]));
    const strangers = changes.filter(({ branchId }) => !branches.has(branchId));
    if (strangers.length > 0) {
      throw unknownSourceRowRefusal(
        'branchId',
        strangers.map(({ branchId }) => branchId),
      );
    }
    const moved = changes.filter(({ seenAreaId, areaId }) => seenAreaId !== areaId);
    await marketingAreas.assertChoosable(
      moved.flatMap(({ areaId }) => (areaId === null ? [] : [areaId])),
      'areaId',
    );

    await repository.ensureCollection();
    try {
      await unitOfWork(async (session) => {
        const now = await repository.areasOf(
          changes.map(({ branchId }) => branchId),
          session,
        );
        const elsewhere = changes.filter(
          (change) => (now.get(change.branchId) ?? null) !== change.seenAreaId,
        );
        if (elsewhere.length > 0) {
          throw movedAreasRefusal(elsewhere.map(({ branchId }) => branchId));
        }
        if (moved.length > 0) await repository.setAreas(moved, ctx.userId, session);
      });
    } catch (error) {
      if (isDuplicateWrite(error)) throw new StaleDocumentError();
      throw error;
    }
    if (moved.length > 0) await this.audit(wanted, moved, branches);
    return moved.length;
  }

  /** The active area a text names, by the areas' own fold — which never meets two (§5.3). */
  private async suggester(needed: boolean) {
    const areas = new Map(
      (needed ? await marketingAreas.allActive() : []).map((area) => [area.nameKey, area]),
    );
    return (areaText: string | null): MarketingBranchAreaDto['suggestion'] => {
      const area = areaText === null ? undefined : areas.get(marketingAreas.fold(areaText));
      return area === undefined
        ? null
        : { id: String(area._id), name: { ar: area.name.ar, en: area.name.en } };
    };
  }

  /** One row for the save, each branch by its name, from the area it had to the one it has. */
  private async audit(
    bankId: string,
    moved: readonly { branchId: string; seenAreaId: string | null; areaId: string | null }[],
    branches: ReadonlyMap<string, ClientSourceBranch>,
  ): Promise<void> {
    const names = await marketingAreas.names(
      moved.flatMap(({ seenAreaId, areaId }) => [seenAreaId, areaId]).filter((id) => id !== null),
    );
    const nameOf = (id: string | null) => (id === null ? null : (names.get(id)?.ar ?? id));
    await auditService.record({
      entityRef: branchAreasRef(bankId),
      action: 'update',
      changes: moved.map(({ branchId, seenAreaId, areaId }) => ({
        field: branches.get(branchId)?.name ?? branchId,
        old: nameOf(seenAreaId),
        new: nameOf(areaId),
      })),
    });
  }
}

export const marketingBranchAreaService = new MarketingBranchAreaService();
