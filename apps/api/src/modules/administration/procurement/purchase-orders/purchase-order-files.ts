// The files of a purchase order (P4 plan §4.3, §8.2; ADR-023): one, the copy that came back from the
// supplier signed and stamped (OD-31 A). It is optional, and nothing waits for it. The supplier's offer
// is on the RFQ. Files owns the bytes, filed under the order, and asks this file's AUTHORIZER; the slot
// itself is every signed paper's, in `shared/signed-papers.ts`, and what stands here is how an order is
// judged for it: filed or replaced once the order is issued, withdrawn, for a wrong file, only until
// it closes (OD-59 (iii)), and on a cancelled order left as it was, to be read alone.
import {
  PO_SIGNED_COPY_WITHDRAWABLE,
  PO_TAKES_SIGNED_COPY,
  type AdministrationPurchaseOrderGuardSet,
  type ScanStatus,
} from '@ecms/contracts';
import {
  fileService,
  type FileEntityAuthorizer,
  type UploadedBinary,
} from '../../../../platform/files';
import { keyReachesBranch, scopeSelector, type AuthContext } from '../../../../shared/types';
import { type LinkedFileContent } from '../../shared/file-store';
import { SignedPapers, type SignedPaperAct } from '../../shared/signed-papers';
import { runAdministrationHook } from '../../shared/test-hooks';
import { auditPurchaseOrderSignedCopy } from './purchase-order-audit';
import { type AdministrationPurchaseOrderDoc } from './purchase-order.model';
import { administrationPurchaseOrderRepository as repository } from './purchase-order.repository';
import { administrationPurchaseOrderService as service } from './purchase-order.service';

const VIEW = 'administrationPurchaseOrder.view';
const ISSUE = 'administrationPurchaseOrder.issue';

/** The statuses each act on the copy starts from. */
const STARTS_FROM: Readonly<Record<SignedPaperAct, AdministrationPurchaseOrderGuardSet>> = {
  file: PO_TAKES_SIGNED_COPY,
  withdraw: PO_SIGNED_COPY_WITHDRAWABLE,
};

/**
 * May this caller reach an order's files? A read is the record's own, so whoever decides the order
 * sees the copy too. A write asks `.issue` over the order's branch while it takes a copy. A delete is
 * asked apart, so that Files' own delete does not take what a closed order keeps (its archive and its
 * purge are asked as writes): it asks `.issue` too, while the copy may be withdrawn, or once the order
 * names none, when all it can remove is a file that no record holds (an upload that a cancel overtook).
 * An order the caller cannot find denies rather than throws: they learn nothing.
 */
export const purchaseOrderFileAuthorizer: FileEntityAuthorizer = {
  entityType: 'purchaseOrder',
  understandsDelete: true,
  async authorize({ ctx, entityId, intent }): Promise<boolean> {
    if (intent === 'read') return (await service.readable(entityId, ctx)) !== null;
    const order = await repository.findById(entityId, scopeSelector(ctx, ISSUE));
    if (order === null || !keyReachesBranch(ctx, ISSUE, String(order.branchId))) return false;
    if (intent === 'write') return PO_TAKES_SIGNED_COPY[order.status];
    return order.signedCopy === null || PO_SIGNED_COPY_WITHDRAWABLE[order.status];
  },
};

const signedCopies = new SignedPapers<AdministrationPurchaseOrderDoc>({
  readKey: VIEW,
  none: 'this purchase order has no signed copy',
  linked: (order) => order.signedCopy,
  judge: async (ctx, id, input, act) => {
    const { before, scope } = await service.loadFor(ISSUE, STARTS_FROM[act], id, input, ctx);
    return { doc: before, scope };
  },
  ready: () => repository.ensureCollection(),
  // A literal entity pair (design §11.1).
  upload: (ctx, order, categoryId, binary) =>
    fileService.upload(
      ctx,
      {
        moduleId: 'administration',
        entityType: 'purchaseOrder',
        entityId: String(order._id),
        categoryId,
        visibility: 'private',
        tags: [],
      },
      binary,
    ),
  write: async ({ doc: order, scope }, link, by) => {
    const read = { version: order.__v, from: STARTS_FROM[link === null ? 'withdraw' : 'file'] };
    await runAdministrationHook('purchaseOrder.signedCopy.beforeWrite');
    return repository.linkSignedCopy(String(order._id), read, link, by, scope);
  },
  audit: auditPurchaseOrderSignedCopy,
});

class AdministrationPurchaseOrderFiles {
  /** File the copy that came back signed, or a newer version of it. */
  async fileSignedCopy(
    ctx: AuthContext,
    id: string,
    input: { version: number },
    binary: UploadedBinary,
  ): Promise<AdministrationPurchaseOrderDoc> {
    return signedCopies.file(ctx, id, input, binary);
  }

  async withdrawSignedCopy(
    ctx: AuthContext,
    id: string,
    input: { version: number },
  ): Promise<AdministrationPurchaseOrderDoc> {
    return signedCopies.withdraw(ctx, id, input);
  }

  /** Its bytes, to whoever may open the order, whatever became of it since. */
  async readSignedCopy(ctx: AuthContext, id: string): Promise<LinkedFileContent> {
    return signedCopies.content(ctx, await service.get(id, ctx));
  }

  /** Its scan state as the record shows it; null also where there is none. */
  async signedCopyScan(order: AdministrationPurchaseOrderDoc): Promise<ScanStatus | null> {
    return signedCopies.scan(order);
  }
}

export const administrationPurchaseOrderFiles = new AdministrationPurchaseOrderFiles();
