// The asset register (design §2.2, §4.1). IT-1 registers, edits, resolves by code and prints
// labels; custody (assign/return/transfer/dispose) and the asset event history are IT-2. Status
// is derived (FR-2): registration is the only operation here, so every asset it touches is
// `inStock`.
import { Types, type FilterQuery } from 'mongoose';
import {
  ItEvents,
  type CreateItAsset,
  type ItAssetLabels,
  type ItAssetNamesDto,
  type ListItAssetNamesQuery,
  type ListItAssetsQuery,
  type Paginated,
  type UpdateItAsset,
} from '@ecms/contracts';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../../shared/errors';
import { type ScopeSelector } from '../../../shared/types';
import { auditService } from '../../../platform/audit';
import { diffChanges } from '../../../shared/utils/diff';
import { emit } from '../../../platform/kernel/event-bus';
import { pdfDriverEnabled, renderPdfFromHtml } from '../../../platform/pdf';
import { itCatalogItemRepository } from '../catalog-items';
import { itVendorRepository } from '../vendors';
import { itAssetRepository } from './asset.repository';
import { itAssetAssignmentRepository } from './assignment.repository';
import { itAssetEventRepository } from './asset-event.repository';
import { itMaintenanceOrderRepository } from '../maintenance/order.repository';
import { itConsumableMovementRepository } from '../consumables/consumable-movement.repository';
import { nextAssetCode } from './asset-sequence';
import { warrantyEndingWithin } from './warranty-window';
import { buildAssetLabelSheetHtml, renderLabelQrs } from './asset-labels';
import { holderOfInterval, signerOf } from './custody-holder';
import { custodianLabels, employeeLabels } from './custody-labels';
import {
  type ItAssetDoc,
  type ItAssetPurchaseSub,
  type ItAssetSpecsSub,
  type ItAssetWarrantySub,
} from './asset.model';
// Types only, and imported as such: the mapper module reaches every IT model, which a service
// that only names the label shape has no reason to load.
import type { ItAssetHolderLabels } from '../it.mappers';

/**
 * The most names the name filter is offered. A register names its devices by model, so a few
 * hundred names cover thousands of assets; the bound keeps the answer a list, never a dump.
 */
export const ASSET_NAMES_CAP = 1000;

const arabicOrder = new Intl.Collator('ar');

/** The categories filter (one or more chosen) as the condition on an asset's `categoryId`. */
const categoriesIn = (ids: readonly string[]): { $in: Types.ObjectId[] } => ({
  $in: ids.map((id) => new Types.ObjectId(id)),
});

const entityRef = (id: string) => ({ moduleId: 'it', entityType: 'asset', entityId: id });

const snapshot = (doc: ItAssetDoc) => ({
  assetCode: doc.assetCode,
  name: doc.name,
  description: doc.description,
  categoryId: String(doc.categoryId),
  status: doc.status,
  serialNumber: doc.serialNumber,
  model: doc.model,
  manufacturer: doc.manufacturer,
  externalTag: doc.externalTag,
  branchId: String(doc.branchId),
  location: doc.location,
  purchase: doc.purchase,
  warranty: doc.warranty,
  notes: doc.notes,
  specs: doc.specs ?? null,
  accessories: doc.accessories ?? [],
});

const eventPayload = (doc: ItAssetDoc) => ({
  assetId: String(doc._id),
  assetCode: doc.assetCode,
  categoryId: String(doc.categoryId),
});

const toPurchaseSub = (input: NonNullable<CreateItAsset['purchase']>): ItAssetPurchaseSub => ({
  date: input.date ?? null,
  cost: input.cost ?? null,
  vendorId: input.vendorId === undefined ? null : new Types.ObjectId(input.vendorId),
  invoiceRef: input.invoiceRef ?? null,
});

const toSpecsSub = (input: NonNullable<CreateItAsset['specs']>): ItAssetSpecsSub => ({
  processor: input.processor ?? null,
  memory: input.memory ?? null,
  systemType: input.systemType ?? null,
  storage: input.storage ?? null,
  mediaDrive: input.mediaDrive ?? null,
  displayAdapter: input.displayAdapter ?? null,
  graphicsMemory: input.graphicsMemory ?? null,
  networkAdapters: input.networkAdapters ?? [],
});

const toWarrantySub = (input: NonNullable<CreateItAsset['warranty']>): ItAssetWarrantySub => ({
  vendorId: input.vendorId === undefined ? null : new Types.ObjectId(input.vendorId),
  start: input.start,
  end: input.end,
  terms: input.terms ?? null,
});

class ItAssetService {
  private async assertCategory(categoryId: string): Promise<void> {
    const category = await itCatalogItemRepository.findActiveOfKind(categoryId, 'assetCategory');
    if (category === null) {
      throw new BusinessRuleError('categoryId must reference an active asset category');
    }
  }

  private async assertVendor(vendorId: string, field: string): Promise<void> {
    const vendor = await itVendorRepository.findActive(vendorId);
    if (vendor === null) {
      throw new BusinessRuleError(`${field} must reference an active vendor`);
    }
  }

  private async assertReferences(input: {
    categoryId?: string | undefined;
    purchase?: CreateItAsset['purchase'] | null | undefined;
    warranty?: CreateItAsset['warranty'] | null | undefined;
  }): Promise<void> {
    if (input.categoryId !== undefined) await this.assertCategory(input.categoryId);
    const purchaseVendor = input.purchase?.vendorId;
    if (purchaseVendor !== undefined) await this.assertVendor(purchaseVendor, 'purchase.vendorId');
    const warrantyVendor = input.warranty?.vendorId;
    if (warrantyVendor !== undefined) await this.assertVendor(warrantyVendor, 'warranty.vendorId');
  }

  async register(input: CreateItAsset, by: string): Promise<ItAssetDoc> {
    await this.assertReferences(input);
    if (input.serialNumber !== undefined) {
      // The unique partial index is the authority; the pre-check names the colliding field.
      const clash = await itAssetRepository.findBySerial(input.serialNumber);
      if (clash !== null) {
        throw new ConflictError(`serial number "${input.serialNumber}" already registered`);
      }
    }
    const assetCode = await nextAssetCode();
    const doc = await itAssetRepository.create(
      {
        assetCode,
        name: input.name,
        description: input.description ?? null,
        categoryId: new Types.ObjectId(input.categoryId),
        status: 'inStock',
        serialNumber: input.serialNumber ?? null,
        model: input.model ?? null,
        manufacturer: input.manufacturer ?? null,
        externalTag: input.externalTag ?? null,
        branchId: new Types.ObjectId(input.branchId),
        location: input.location ?? null,
        purchase: input.purchase === undefined ? null : toPurchaseSub(input.purchase),
        warranty: input.warranty === undefined ? null : toWarrantySub(input.warranty),
        notes: input.notes ?? null,
        specs: input.specs === undefined ? null : toSpecsSub(input.specs),
        accessories: input.accessories ?? [],
      },
      { by },
    );
    await auditService.record({
      entityRef: entityRef(String(doc._id)),
      action: 'create',
      changes: diffChanges({}, snapshot(doc)),
    });
    await emit(ItEvents.AssetRegistered, eventPayload(doc));
    return doc;
  }

  async list(query: ListItAssetsQuery, scope: ScopeSelector): Promise<Paginated<ItAssetDoc>> {
    const filter: Record<string, unknown> = {};
    // «وعايز الأتنين دول يبقوا Multiselect» — the category and the name filters each take several
    // values: an asset in ANY of the chosen categories, and (ANDed with it) by ANY of the names.
    if (query.categoryId !== undefined) filter.categoryId = categoriesIn(query.categoryId);
    if (query.status !== undefined) filter.status = query.status;
    if (query.branchId !== undefined) filter.branchId = new Types.ObjectId(query.branchId);
    // The name filter commits the register's own names (`names()` below), so each is matched
    // EXACTLY — every asset by one of them, and no other whose name merely contains one.
    if (query.name !== undefined) filter.name = { $in: query.name };
    const holderNamed =
      query.holderEmployeeId !== undefined ||
      query.holderDepartmentId !== undefined ||
      query.locationId !== undefined;
    if (holderNamed || query.holderKind === 'department') {
      // What they hold NOW: the open intervals, matched through the asset's own pointer to its
      // current one — so an asset returned yesterday is not «held» by yesterday's holder. ONE read
      // for every holder filter at once (the employee, «الإدارة», «الموقع», «جهة الاستلام»), so
      // they intersect rather than the last one overwriting the others. The scope still applies to
      // the assets themselves, below.
      const open = await itAssetAssignmentRepository.listOpenWhere({
        employeeId: query.holderEmployeeId,
        departmentId: query.holderDepartmentId,
        locationId: query.locationId,
        kind: query.holderKind,
      });
      filter.currentAssignmentId = { $in: open };
    } else if (query.holderKind === 'employee') {
      // «موظف» alone: held now, and not by a department — the departments' open intervals are the
      // few, so they are the list read; every employee's would be the register.
      const departmentHeld = await itAssetAssignmentRepository.listOpenWhere({
        kind: 'department',
      });
      filter.currentAssignmentId = { $ne: null, $nin: departmentHeld };
    }
    if (query.warrantyEndsWithinDays !== undefined) {
      // The dashboard's warranty row opened as a list. Its own `$and` clause: the window carries a
      // status condition of its own (not disposed), which must narrow the status filter above
      // rather than overwrite it.
      filter.$and = [warrantyEndingWithin(query.warrantyEndsWithinDays, new Date())];
    }
    if (query.warrantyEndsWithinDays !== undefined) {
      // The dashboard's warranty row opened as a list. Its own `$and` clause: the window carries a
      // status condition of its own (not disposed), which must narrow the status filter above
      // rather than overwrite it.
      filter.$and = [warrantyEndingWithin(query.warrantyEndsWithinDays, new Date())];
    }
    if (query.search !== undefined && query.search !== '') {
      const pattern = new RegExp(query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [
        { assetCode: pattern },
        { name: pattern },
        { serialNumber: pattern },
        { externalTag: pattern },
      ];
    }
    return itAssetRepository.list({
      filter,
      page: query.page,
      pageSize: query.pageSize,
      sortBy: query.sortBy,
      sortDir: query.sortDir,
      sortableFields: ['createdAt', 'assetCode', 'name', 'status'],
      scope,
    });
  }

  /**
   * The name filter's options — «Drop Down مع قابليه للكتابة»: every name the reader's scope holds,
   * in Arabic order, at most `ASSET_NAMES_CAP`. With categories chosen, only the names of assets in
   * them — «والبيانات اللى فى فلتر الفئات هي نفسها تتفلتر بناء على الفئات» — so the name filter
   * never offers a name the category filter beside it has already ruled out.
   */
  async names(scope: ScopeSelector, query: ListItAssetNamesQuery): Promise<ItAssetNamesDto> {
    const filter: FilterQuery<ItAssetDoc> = {};
    if (query.categoryId !== undefined) filter.categoryId = categoriesIn(query.categoryId);
    const values = await itAssetRepository.distinctNames(scope, filter);
    const names = values
      .filter((value): value is string => typeof value === 'string' && value.trim() !== '')
      .sort(arabicOrder.compare);
    // Said, not hidden: the screen drops a chosen name the list no longer holds, and a name cut off
    // by the cap is not a name the categories lack.
    return { names: names.slice(0, ASSET_NAMES_CAP), truncated: names.length > ASSET_NAMES_CAP };
  }

  /**
   * Who holds each asset on ONE response — «لو متسلم اسم الشخص اللى متسلمله الحاجة»: the intervals
   * the assets point at, read by id in one go, then their employees through the directory in one
   * batch. Two reads per response, never two per row — the mobile lines' `holderLabels`. Read by id
   * without scope: the assets were already read under the caller's, and an interval is theirs. A
   * page with department custody reads two more — its departments and its places — and its
   * responsible people ride the one directory batch (`custody-labels.ts`).
   *
   * Beside them, ONE read for the page's ids says which assets an order open or in progress holds
   * (`hasActiveMaintenance`) — the screen leaves those out of a move before it is refused.
   */
  async holderLabels(assets: readonly ItAssetDoc[]): Promise<ItAssetHolderLabels> {
    const [found, activeMaintenance] = await Promise.all([
      itAssetAssignmentRepository.findByIdsSystem(
        assets.flatMap((asset) =>
          asset.currentAssignmentId == null ? [] : [String(asset.currentAssignmentId)],
        ),
      ),
      itMaintenanceOrderRepository.activeAssetIds(assets.map((asset) => String(asset._id))),
    ]);
    const intervals = found.filter(
      (interval) => interval.returnedAt === null && !interval.isDeleted,
    );
    const holders = intervals.map(holderOfInterval);
    const [employees, custodians] = await Promise.all([
      // The employee holders and the people who signed for a department, in ONE batch. Nobody to
      // name — an asset page that is all in stock asks the directory nothing.
      employeeLabels(holders.map(signerOf)),
      custodianLabels(holders),
    ]);
    return {
      intervals: new Map(intervals.map((interval) => [String(interval._id), interval])),
      employees,
      ...custodians,
      activeMaintenance,
    };
  }

  async getById(id: string, scope: ScopeSelector): Promise<ItAssetDoc> {
    return itAssetRepository.getById(id, scope);
  }

  async getByCode(assetCode: string, scope: ScopeSelector): Promise<ItAssetDoc> {
    const doc = await itAssetRepository.findByCode(assetCode, scope);
    if (doc === null) throw new NotFoundError(`asset "${assetCode}" not found`);
    return doc;
  }

  async update(
    id: string,
    input: UpdateItAsset,
    by: string,
    scope: ScopeSelector,
  ): Promise<ItAssetDoc> {
    const before = await itAssetRepository.getById(id, scope);
    await this.assertReferences({
      categoryId: input.categoryId,
      purchase: input.purchase ?? undefined,
      warranty: input.warranty ?? undefined,
    });
    if (input.serialNumber !== undefined && input.serialNumber !== null) {
      const clash = await itAssetRepository.findBySerial(input.serialNumber);
      if (clash !== null && String(clash._id) !== id) {
        throw new ConflictError(`serial number "${input.serialNumber}" already registered`);
      }
    }
    const set: Partial<ItAssetDoc> = {};
    if (input.name !== undefined) set.name = input.name;
    if (input.description !== undefined) set.description = input.description;
    if (input.categoryId !== undefined) set.categoryId = new Types.ObjectId(input.categoryId);
    if (input.serialNumber !== undefined) set.serialNumber = input.serialNumber;
    if (input.model !== undefined) set.model = input.model;
    if (input.manufacturer !== undefined) set.manufacturer = input.manufacturer;
    if (input.externalTag !== undefined) set.externalTag = input.externalTag;
    if (input.location !== undefined) set.location = input.location;
    if (input.purchase !== undefined) {
      set.purchase = input.purchase === null ? null : toPurchaseSub(input.purchase);
    }
    if (input.warranty !== undefined) {
      set.warranty = input.warranty === null ? null : toWarrantySub(input.warranty);
    }
    if (input.notes !== undefined) set.notes = input.notes;
    if (input.specs !== undefined)
      set.specs = input.specs === null ? null : toSpecsSub(input.specs);
    if (input.accessories !== undefined) set.accessories = input.accessories;
    const updated = await itAssetRepository.updateById(id, set, { by, version: input.version });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'update',
      changes: diffChanges(snapshot(before), snapshot(updated)),
    });
    await emit(ItEvents.AssetUpdated, eventPayload(updated));
    return updated;
  }

  /**
   * FR-5's real question: has this asset ever been USED?
   *
   * The status alone never answered it. An asset assigned and then returned is `inStock` again
   * while carrying a full custody chain, so the old `status === 'inStock'` guard let it be deleted
   * — the exact case FR-5 exists to forbid ("never hard-deleted once they carry any §2.3 event
   * beyond `registered`"). The comment above this method said IT-2 would tighten it; that never
   * happened, and it could not have, because nothing writes a `registered` event for the guard to
   * measure "beyond" from.
   *
   * So the rule is stated directly instead: an asset is deletable only while it has no history and
   * nothing operational points at it. Every consumer that starts referencing assets adds its check
   * HERE, to this one list — never a private guard of its own, which is how the general rule drifts
   * out of step with the module.
   */
  private async assertRegisteredInError(doc: ItAssetDoc): Promise<void> {
    const refuse = (reason: string): never => {
      throw new BusinessRuleError(
        `asset ${doc.assetCode} ${reason}; only a registered-in-error asset with no history can be deleted (FR-5)`,
      );
    };

    if (doc.status !== 'inStock') refuse(`is ${doc.status}`);

    const assetId = doc._id;
    // Ordered cheapest-first, and each one is a different kind of "it was used": a history entry,
    // a custody interval (open OR closed), a maintenance order (an open one writes no event yet),
    // a consumable installed on it (FR-20 — the ledger and the signed memo name it; an issue
    // writes no asset event) — now, or before a «تعديل الجهاز» moved it to another device: the
    // signed copy on file and the audit trail still name this one.
    if (await itAssetEventRepository.exists({ subjectId: assetId })) refuse('has history');
    if (await itAssetAssignmentRepository.exists({ assetId })) {
      refuse("has been in someone's custody");
    }
    if (await itMaintenanceOrderRepository.exists({ assetId })) {
      refuse('carries a maintenance order');
    }
    if (
      await itConsumableMovementRepository.exists({
        $or: [{ assetId }, { installedOnBefore: assetId }],
      })
    ) {
      refuse('has consumables installed on it');
    }
  }

  /** FR-5: delete is the registered-in-error window, and nothing else. */
  async remove(id: string, by: string, scope: ScopeSelector): Promise<void> {
    const doc = await itAssetRepository.getById(id, scope);
    await this.assertRegisteredInError(doc);
    await itAssetRepository.softDeleteById(id, { by });
    await auditService.record({
      entityRef: entityRef(id),
      action: 'delete',
      changes: diffChanges(snapshot(doc), {}),
    });
  }

  /**
   * Label sheet (design §4.2): PDF when the chromium driver is configured, the same HTML as a
   * print view when it is not — nothing in dev/CI depends on a browser binary.
   */
  async renderLabels(
    input: ItAssetLabels,
    scope: ScopeSelector,
  ): Promise<{ kind: 'pdf'; body: Buffer } | { kind: 'html'; body: string }> {
    const assets = await itAssetRepository.findManyByIds(input.assetIds, scope);
    if (assets.length === 0) throw new NotFoundError('none of the requested assets exist');
    const labels = await renderLabelQrs(
      assets.map((a) => ({ assetCode: a.assetCode, name: a.name })),
    );
    const html = buildAssetLabelSheetHtml(labels);
    if (pdfDriverEnabled()) {
      const pdf = await renderPdfFromHtml(html);
      if (pdf !== null) return { kind: 'pdf', body: pdf };
    }
    return { kind: 'html', body: html };
  }
}

export const itAssetService = new ItAssetService();
