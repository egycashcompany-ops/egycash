// A material request's acts (P6 plan §4). This slice ships its draft: made, edited by its requester alone,
// and cancelled or withdrawn. Who may reach it is judged as on a purchase request, whose road it walks: the
// key's scope finds it, the key must cover its department, and a draft is its requester's own.
import {
  MR_CANCELLABLE,
  MR_CONTENT_EDITABLE,
  type AdministrationAvailableActionDto,
  type AdministrationLineUnitDto,
  type AdministrationMaterialRequestLineEdit,
  type CancelAdministrationMaterialRequest,
  type CreateAdministrationMaterialRequest,
  type ListAdministrationMaterialRequestsQuery,
  type Paginated,
  type UpdateAdministrationMaterialRequest,
} from '@ecms/contracts';
import { Types } from 'mongoose';
import {
  AppError,
  ForbiddenError,
  NotFoundError,
  StaleDocumentError,
} from '../../../../shared/errors';
import {
  hasPermission,
  keyCoversUnit,
  scopeSelector,
  selectorBranches,
  type AuthContext,
  type ScopeSelector,
} from '../../../../shared/types';
import {
  itemActiveFor,
  itemCopyOf,
  itemSnapsOf,
  unitChangedRefusal,
  unitsNowOf,
} from '../../catalog/items/index';
import { requesterNow, requesterOn } from '../../people/index';
import { branchSnap } from '../../shared/branch-snap';
import { addDaysYmd, cairoDayStart } from '../../shared/cairo-day';
import { documentNumberAt, seriesCounterOf } from '../../shared/document-number';
import { assertCurrentVersion, escapeRegExp } from '../../shared/master-data';
import { inactiveItemsRefusal, isRequester, refuseIf } from '../../shared/refusals';
import { runAdministrationHook } from '../../shared/test-hooks';
import { cancelAuthorityOf } from '../../shared/withdrawal';
import {
  auditMaterialRequestCancelled,
  auditMaterialRequestCreated,
  auditMaterialRequestEdited,
} from './material-request-audit';
import {
  cancelAuthorityRefusal,
  cancelRuleRefusal,
  draftLinesRefusal,
  invalidTransition,
  materialRequestActions,
} from './material-request-rules';
import { filingPlaceOf, storeToAsk } from './material-request-warehouses';
import {
  type AdministrationMaterialRequestDoc,
  type AdministrationMaterialRequestLineSub,
} from './material-request.model';
import { administrationMaterialRequestRepository as repository } from './material-request.repository';

const VIEW = 'administrationMaterialRequest.view';
const EDIT = 'administrationMaterialRequest.edit';
const CANCEL = 'administrationMaterialRequest.cancel';

/** An id as the database spells it: the contract takes A-F too, and ids compare as strings. */
const canonicalId = (id: string): string => String(new Types.ObjectId(id));

/** The requests' yearly counters, each raised outside the transaction that takes a number. */
const ensureSeriesCounter = seriesCounterOf(repository);

/** This Cairo year's request counter, at every boot; each submission makes sure of its own year's. */
export const ensureMaterialRequestNumberCounter = async (at = new Date()): Promise<void> => {
  await ensureSeriesCounter(documentNumberAt('materialRequest', at).series);
};

/** What a draft's record says of its items beside the request itself; null once it left draft. */
export interface MaterialRequestRecord {
  /** The unit each item is counted in now. */
  units: ReadonlyMap<string, AdministrationLineUnitDto> | null;
  /** The items that have retired since their lines were written. */
  retired: ReadonlySet<string> | null;
}

class AdministrationMaterialRequestService {
  /** The register, newest first, within the reader's `.view` reach. */
  async list(
    query: ListAdministrationMaterialRequestsQuery,
    ctx: AuthContext,
  ): Promise<Paginated<AdministrationMaterialRequestDoc>> {
    const filter: Record<string, unknown> = {};
    if (query.status !== undefined) filter.status = { $in: query.status };
    if (query.issueStatus !== undefined) filter.issueStatus = { $in: query.issueStatus };
    if (query.warehouseId !== undefined) filter.warehouseId = new Types.ObjectId(query.warehouseId);
    if (query.departmentId !== undefined) {
      filter.departmentId = new Types.ObjectId(query.departmentId);
    }
    if (query.mine === true) filter.requesterUserId = new Types.ObjectId(ctx.userId);
    if (query.from !== undefined || query.to !== undefined) {
      filter.createdAt = {
        ...(query.from === undefined ? {} : { $gte: cairoDayStart(query.from) }),
        ...(query.to === undefined ? {} : { $lt: cairoDayStart(addDaysYmd(query.to, 1)) }),
      };
    }
    // The start of a number as typed, without regard to case: a draft never submitted has none.
    if (query.search !== undefined && query.search !== '') {
      filter.number = new RegExp(`^${escapeRegExp(query.search)}`, 'i');
    }
    return repository.list({
      filter,
      page: query.page,
      pageSize: query.pageSize,
      sortBy: 'createdAt',
      sortDir: 'desc',
      sortableFields: ['createdAt'],
      scope: scopeSelector(ctx, VIEW),
    });
  }

  async get(id: string, ctx: AuthContext): Promise<AdministrationMaterialRequestDoc> {
    const doc = await this.readable(id, ctx);
    if (doc === null) throw new NotFoundError('material request not found');
    return doc;
  }

  /**
   * The request as `get` finds it for this reader, or null where it would 404. A write's answer asks it
   * too: a role may hold `.create` without a key that reads, and the answer to a write must not be the read
   * that gate refuses.
   */
  async readable(id: string, ctx: AuthContext): Promise<AdministrationMaterialRequestDoc | null> {
    return hasPermission(ctx, VIEW) ? repository.findById(id, scopeSelector(ctx, VIEW)) : null;
  }

  /**
   * What a draft's record says beside it: the unit each item is counted in now, which may have changed since
   * its line was written, and which of them have retired. A submission refuses both.
   */
  async recordOf(doc: AdministrationMaterialRequestDoc): Promise<MaterialRequestRecord> {
    if (!MR_CONTENT_EDITABLE[doc.status]) return { units: null, retired: null };
    const items = await itemSnapsOf(doc.lines.map(({ itemId }) => String(itemId)));
    const retired = [...items].filter(([, { item }]) => !itemActiveFor(item, 'newReference'));
    return { units: unitsNowOf(items), retired: new Set(retired.map(([id]) => id)) };
  }

  /** What this reader may do with the request now (P6 plan §4.4). */
  async actionsFor(
    doc: AdministrationMaterialRequestDoc,
    ctx: AuthContext,
  ): Promise<AdministrationAvailableActionDto[]> {
    const branchId = String(doc.branchId);
    const departmentId = String(doc.departmentId);
    return materialRequestActions({
      status: doc.status,
      requesterUserId: doc.requesterUserId,
      userId: ctx.userId,
      holds: (key) => hasPermission(ctx, key),
      covers: (key) => keyCoversUnit(ctx, key, branchId, departmentId),
      // `keyCoversUnit` ignores the top bar's choice and the write's scoped load does not (ADR-028).
      loads: (key) => {
        const reach = selectorBranches(scopeSelector(ctx, key));
        return reach === 'all' || reach.includes(branchId);
      },
      viewReads: MR_CANCELLABLE[doc.status] && (await this.readable(String(doc._id), ctx)) !== null,
    });
  }

  /** A draft of its caller, on a store of the branch they work in. */
  async create(
    input: CreateAdministrationMaterialRequest,
    ctx: AuthContext,
  ): Promise<AdministrationMaterialRequestDoc> {
    const { employee, copyId, branchId } = await filingPlaceOf(ctx);
    const store = await storeToAsk(input.warehouseId, branchId);
    const lines = await this.linesFrom(input.lines, []);
    const [requester, branch] = await Promise.all([
      requesterOn(employee, copyId),
      branchSnap(branchId),
    ]);

    await repository.ensureCollection();
    const doc = await repository.create(
      {
        number: null,
        status: 'draft',
        issueStatus: 'notIssued',
        branchId: new Types.ObjectId(branchId),
        departmentId: new Types.ObjectId(copyId),
        branch,
        requesterUserId: new Types.ObjectId(ctx.userId),
        requesterEmployeeId: new Types.ObjectId(employee.employeeId),
        ...requester,
        warehouseId: store.warehouseId,
        warehouse: { code: store.snap.code, name: store.snap.name },
        notes: input.notes ?? null,
        lines,
      },
      { by: ctx.userId },
    );
    await auditMaterialRequestCreated(doc);
    return doc;
  }

  /**
   * A draft's edit: the requester's own, at its version. The lines it sends are judged whole, as they are
   * named now; lines it leaves out are kept as they are, their items' names alone refreshed. So is the
   * store it asks when the edit names none: one that has retired since is refused either way.
   */
  async update(
    id: string,
    input: UpdateAdministrationMaterialRequest,
    ctx: AuthContext,
  ): Promise<AdministrationMaterialRequestDoc> {
    const scope = scopeSelector(ctx, EDIT);
    const before = await repository.findById(id, scope);
    if (before === null) throw new NotFoundError('material request not found');
    if (!keyCoversUnit(ctx, EDIT, String(before.branchId), String(before.departmentId))) {
      throw new ForbiddenError(`${EDIT} does not cover this material request's department`);
    }
    if (!isRequester(before, ctx.userId)) {
      throw new ForbiddenError('a draft is edited by its requester alone');
    }
    if (!MR_CONTENT_EDITABLE[before.status]) throw invalidTransition(before.status);
    assertCurrentVersion(before, input.version);
    const branchId = String(before.branchId);
    const store = await storeToAsk(input.warehouseId ?? String(before.warehouseId), branchId);
    const lines =
      input.lines === undefined
        ? await this.linesNow(before.lines)
        : await this.linesFrom(input.lines, before.lines);
    const [requester, branch] = await Promise.all([requesterNow(before), branchSnap(branchId)]);

    // Never the branch, the department or the requester: a request stays filed where it was made.
    const set: Partial<AdministrationMaterialRequestDoc> = {
      warehouseId: store.warehouseId,
      warehouse: { code: store.snap.code, name: store.snap.name },
      lines,
      branch,
      ...requester,
    };
    if (input.notes !== undefined) set.notes = input.notes;

    await repository.ensureCollection();
    const updated = await repository.updateById(id, set, {
      by: ctx.userId,
      version: input.version,
      scope,
    });
    await auditMaterialRequestEdited(before, updated);
    return updated;
  }

  /**
   * A cancel, or the requester's own withdrawal (rows 6 to 8): the request is found under `.view`, and then
   * the caller either holds `.cancel` over its department or is its requester. A draft's alone until a
   * request can leave draft.
   */
  async cancel(
    id: string,
    input: CancelAdministrationMaterialRequest,
    ctx: AuthContext,
  ): Promise<AdministrationMaterialRequestDoc> {
    const scope = scopeSelector(ctx, VIEW);
    const before = await repository.findById(id, scope);
    if (before === null) throw new NotFoundError('material request not found');
    const authority = cancelAuthorityOf({
      coversCancel: keyCoversUnit(
        ctx,
        CANCEL,
        String(before.branchId),
        String(before.departmentId),
      ),
      requester: isRequester(before, ctx.userId),
    });
    const refusal = cancelAuthorityRefusal(before.status, authority);
    // `cancelAuthorityRefusal` answers a null authority; the second half only tells the type system.
    if (refusal !== null || authority === null) {
      throw refusal ?? new ForbiddenError('material request not cancellable by this caller');
    }
    assertCurrentVersion(before, input.version);
    refuseIf(
      cancelRuleRefusal({
        status: before.status,
        authority,
        number: before.number,
        approvalSteps: before.approvalSteps,
        reason: input.reason,
      }),
    );

    await repository.ensureCollection();
    await runAdministrationHook('materialRequest.cancel.beforeWrite');
    const after = await this.cancelDraft(id, input, ctx, scope);
    await auditMaterialRequestCancelled(before, after);
    return after;
  }

  /**
   * A draft's cancel: the draft's own versioned update, under its draft condition. That condition is the
   * edit's and not the cancel's, so its miss is read again in the cancel's own words: 404 once the scope no
   * longer finds it, 422 once its status defines no cancel, else 409.
   */
  private async cancelDraft(
    id: string,
    { version, reason }: CancelAdministrationMaterialRequest,
    ctx: AuthContext,
    scope: ScopeSelector,
  ): Promise<AdministrationMaterialRequestDoc> {
    try {
      return await repository.updateById(
        id,
        {
          status: 'cancelled',
          cancelledAt: new Date(),
          cancelledByUserId: new Types.ObjectId(ctx.userId),
          cancelReason: reason ?? null,
        },
        { by: ctx.userId, version, scope },
      );
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      const current = await repository.findById(id, scope);
      if (current === null) throw new NotFoundError('material request not found');
      throw MR_CANCELLABLE[current.status]
        ? new StaleDocumentError()
        : invalidTransition(current.status);
    }
  }

  /**
   * The lines a create or an edit sends, judged together, each with its item copied. A line keeps the id it
   * is sent with, and its counters with it. `stored` are the draft's lines, whose ids may be kept, and the
   * unit with them: a quantity stands in the unit its writer was shown (`itemCopyOf`). A new line names no
   * retired item; one that names the same item still may (OD-70 A).
   */
  private async linesFrom(
    sent: readonly AdministrationMaterialRequestLineEdit[],
    stored: readonly AdministrationMaterialRequestLineSub[],
  ): Promise<AdministrationMaterialRequestLineSub[]> {
    const items = await itemSnapsOf(sent.map(({ itemId }) => itemId));
    const wanted = sent.map((line, i) => {
      const named = items.get(canonicalId(line.itemId));
      if (named === undefined) throw new NotFoundError(`lines[${String(i)}]: item not found`);
      const lineId = line.lineId === undefined ? undefined : canonicalId(line.lineId);
      const kept = stored.find(({ _id }) => String(_id) === lineId);
      return { ...line, lineId, named, kept };
    });
    refuseIf(
      draftLinesRefusal(
        wanted.map(({ lineId, named }) => ({ lineId, stockTracked: named.snap.stockTracked })),
        new Set(stored.map(({ _id }) => String(_id))),
      ),
    );
    refuseIf(
      inactiveItemsRefusal(
        wanted.flatMap(({ named: { item }, kept }, i) => {
          const act = kept?.itemId.equals(item._id) ? 'existingReference' : 'newReference';
          return itemActiveFor(item, act) ? [] : [i];
        }),
      ),
    );
    const outdated: number[] = [];
    const lines = wanted.map(({ named, unitId, kept, qty, notes = null }, i) => {
      const copy = itemCopyOf(named, unitId, kept);
      if (copy === null) {
        outdated.push(i);
        return null;
      }
      const { _id = new Types.ObjectId(), issuedQty = 0, cancelledQty = 0 } = kept ?? {};
      return { _id, ...copy, qty, issuedQty, cancelledQty, notes };
    });
    refuseIf(unitChangedRefusal(outdated));
    return lines.filter((line) => line !== null);
  }

  /** A draft's lines as they stand, each with its item as it is called now, in the unit it was written in. */
  private async linesNow(
    stored: readonly AdministrationMaterialRequestLineSub[],
  ): Promise<AdministrationMaterialRequestLineSub[]> {
    const items = await itemSnapsOf(stored.map(({ itemId }) => String(itemId)));
    return stored.map((line) => {
      const named = items.get(String(line.itemId));
      return named === undefined ? line : { ...line, ...itemCopyOf(named, line.unitId, line) };
    });
  }
}

export const administrationMaterialRequestService = new AdministrationMaterialRequestService();
