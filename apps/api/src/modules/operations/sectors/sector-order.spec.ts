// «القطاعات» (2026-12-01) — the catalog's order, pinned without a database. The twin of
// shift-types/shift-type-order.spec.ts: the sectors are dragged the way the shift types are.
import { Types } from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { auditService } from '../../../platform/audit';
import { operationsSectorRepository } from './sector.repository';
import { bySectorOrder, operationsSectorService } from './sector.service';
import { type OperationsSectorDoc } from './sector.model';

afterEach(() => vi.restoreAllMocks());

const sector = (name: string, sortOrder: number | null): OperationsSectorDoc =>
  ({
    _id: new Types.ObjectId(),
    name,
    nameEn: null,
    isActive: true,
    sortOrder,
  }) as unknown as OperationsSectorDoc;

describe('the sector catalog’s order', () => {
  it('reads placed sectors first, then the Arabic name', () => {
    const placed = sector('قطاع الوسط', 0);
    const a = sector('أسيوط', null);
    const b = sector('بني سويف', null);
    expect([b, a, placed].sort(bySectorOrder)).toEqual([placed, a, b]);
    // A row written with no place at all reads as unplaced.
    const unplaced = {
      ...sector('الجيزة', null),
      sortOrder: undefined,
    } as unknown as OperationsSectorDoc;
    expect([unplaced, placed].sort(bySectorOrder)).toEqual([placed, unplaced]);
  });

  it('writes the dragged order and keeps the sectors not named after them in their old order', async () => {
    const [a, b, c] = [sector('شمال', 0), sector('جنوب', 1), sector('شرق', 2)];
    vi.spyOn(operationsSectorRepository, 'listAll').mockResolvedValue([c!, b!, a!]);
    const written = vi.spyOn(operationsSectorRepository, 'writeOrder').mockResolvedValue();
    const audited = vi.spyOn(auditService, 'record').mockResolvedValue();
    await operationsSectorService.order({ ids: [String(c!._id)] }, new Types.ObjectId().toString());
    expect(written.mock.calls[0]?.[0].map(String)).toEqual([c, a, b].map((x) => String(x!._id)));
    expect(audited.mock.calls[0]?.[0].entityRef).toEqual({
      moduleId: 'operations',
      entityType: 'sector',
      entityId: String(c!._id),
    });
    expect(audited.mock.calls[0]?.[0].changes).toEqual([
      { field: 'order', old: ['شمال', 'جنوب', 'شرق'], new: ['شرق', 'شمال', 'جنوب'] },
    ]);
  });

  it('refuses an id that is not a sector of the catalog, and writes nothing', async () => {
    vi.spyOn(operationsSectorRepository, 'listAll').mockResolvedValue([sector('شمال', 0)]);
    const written = vi.spyOn(operationsSectorRepository, 'writeOrder').mockResolvedValue();
    const audited = vi.spyOn(auditService, 'record').mockResolvedValue();
    await expect(
      operationsSectorService.order(
        { ids: [new Types.ObjectId().toString()] },
        new Types.ObjectId().toString(),
      ),
    ).rejects.toMatchObject({ httpStatus: 409 });
    expect(written).not.toHaveBeenCalled();
    expect(audited).not.toHaveBeenCalled();
  });
});
