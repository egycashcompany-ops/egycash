// «القطاعات» reference admin (2026-12-01) — «قبل الاتجاه هيكون فيه القطاع هيجى من البيانات المرجعيه
// برضو». Built as «أنواع التشغيل» are (shift-types/shift-type.service.ts): audited, no events, a
// dragged order, archived rather than deleted — and no seed: the values are the owner's.
import {
  MAX_PAGE_SIZE,
  type CreateOperationsSector,
  type ListOperationsReferenceQuery,
  type OrderOperationsSectors,
  type Paginated,
  type UpdateOperationsSector,
} from '@ecms/contracts';
import { ConflictError } from '../../../shared/errors';
import { auditService } from '../../../platform/audit';
import { diffChanges } from '../../../shared/utils/diff';
import { containsText } from '../catalog-search';
import { type OperationsSectorDoc } from './sector.model';
import { operationsSectorRepository } from './sector.repository';

// A literal pair, never a variable `entityType`: the realtime registry's spec derives the audited
// entities from these pairs in the source (docs/12-planning/atm-crew-board.md §11.3).
const entityRef = (id: string) => ({
  moduleId: 'operations',
  entityType: 'sector',
  entityId: id,
});

const snapshot = (doc: OperationsSectorDoc) => ({
  name: doc.name,
  nameEn: doc.nameEn ?? null,
  sortOrder: doc.sortOrder ?? null,
  isActive: doc.isActive,
});

/**
 * The catalog's order: its dragged places first (an unplaced sector reads after every placed one),
 * then the Arabic name. Exported for its spec.
 */
export const bySectorOrder = (a: OperationsSectorDoc, b: OperationsSectorDoc): number =>
  (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER) ||
  a.name.localeCompare(b.name, 'ar');

class OperationsSectorService {
  async create(input: CreateOperationsSector, by: string): Promise<OperationsSectorDoc> {
    const { sortOrder, ...fields } = input;
    const doc = await operationsSectorRepository.create(
      {
        ...fields,
        isActive: true,
        // A new sector joins the END of an arranged list; an unarranged one stays unplaced.
        sortOrder: sortOrder !== undefined ? sortOrder : await this.nextOrder(),
      },
      { by },
    );
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: diffChanges({}, snapshot(doc)),
    });
    return doc;
  }

  private async nextOrder(): Promise<number | null> {
    const max = await operationsSectorRepository.maxOrder();
    return max === null ? null : max + 1;
  }

  /**
   * The catalog — in ITS ORDER when no column is asked for (`bySectorOrder`), the order the ATM
   * board's picker reads in; by the column asked for otherwise. Archived sectors are listed unless
   * `isActive` narrows: a row may still carry one, and the board must name it.
   */
  async list(query: ListOperationsReferenceQuery): Promise<Paginated<OperationsSectorDoc>> {
    const filter: Record<string, unknown> = {};
    if (query.isActive !== undefined) filter.isActive = query.isActive;
    if (query.search !== undefined && query.search !== '') {
      filter.$or = [{ name: containsText(query.search) }, { nameEn: containsText(query.search) }];
    }
    if (query.sortBy === undefined) {
      const all = (await operationsSectorRepository.listAll(filter)).sort(bySectorOrder);
      const pageSize = Math.min(query.pageSize, MAX_PAGE_SIZE);
      const page = Math.max(1, query.page);
      return {
        items: all.slice((page - 1) * pageSize, page * pageSize),
        meta: {
          page,
          pageSize,
          totalItems: all.length,
          totalPages: Math.max(1, Math.ceil(all.length / pageSize)),
        },
      };
    }
    return operationsSectorRepository.list({
      filter,
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      sortableFields: ['name', 'sortOrder', 'createdAt'],
    });
  }

  /** The shift types' `order`, exactly: named ids first, the rest after them in their old order. */
  async order(input: OrderOperationsSectors, by: string): Promise<void> {
    const all = await operationsSectorRepository.listAll();
    const byId = new Map(all.map((sector) => [String(sector._id), sector]));
    const stranger = input.ids.find((id) => !byId.has(id));
    if (stranger !== undefined) {
      throw new ConflictError(`${stranger} is not a sector of the catalog`);
    }
    const named = new Set(input.ids);
    const current = [...all].sort(bySectorOrder);
    const ordered = [
      ...input.ids.map((id) => byId.get(id) as OperationsSectorDoc),
      ...current.filter((sector) => !named.has(String(sector._id))),
    ];
    await operationsSectorRepository.writeOrder(
      ordered.map((sector) => sector._id),
      by,
    );
    const first = ordered[0];
    if (first === undefined) return;
    await auditService.record({
      entityRef: entityRef(String(first._id)),
      action: 'update',
      changes: [
        {
          field: 'order',
          old: current.map((sector) => sector.name),
          new: ordered.map((sector) => sector.name),
        },
      ],
    });
  }

  async update(
    id: string,
    input: UpdateOperationsSector,
    by: string,
  ): Promise<OperationsSectorDoc> {
    const before = await operationsSectorRepository.getById(id);
    const { version, ...fields } = input;
    const updated = await operationsSectorRepository.updateById(id, fields, { by, version });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: diffChanges(snapshot(before), snapshot(updated)),
    });
    return updated;
  }
}

export const operationsSectorService = new OperationsSectorService();
