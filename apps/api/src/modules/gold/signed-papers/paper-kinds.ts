// Each kind of signed gold paper: the grants that read, file and withdraw its signed copy, and the
// record it belongs to.
//
// Filing rides PRINT: whoever prints the paper takes it to be signed and brings it back. Withdrawing
// one is an edit of the record. The control report has no print grant, so it has one of its own.
import { Types } from 'mongoose';
import { type GoldSignedPaperKind } from '@ecms/contracts';
import { currentBranchId, scopeSelector, type AuthContext } from '../../../shared/types';
import { goldDeliveryReceiptRepository } from '../delivery/delivery-receipt.repository';
import { goldReceivingReceiptRepository } from '../receiving/receiving-receipt.repository';
import { goldTransferRepository } from '../transfers/transfer.repository';

export type PaperAct = 'view' | 'file' | 'withdraw';

/** The record a paper is about, as far as its signed copy needs to know it. */
interface PaperOwner {
  branchId: Types.ObjectId | null;
  /** How the file is named in the Files service. */
  title: string;
}

interface PaperKind {
  grants: Record<PaperAct, string>;
  /** Finds the record within the caller's reach; throws NotFound when it is not there for them. */
  owner: (ctx: AuthContext, ref: string, grant: string) => Promise<PaperOwner>;
}

export const PAPER_KINDS: Record<GoldSignedPaperKind, PaperKind> = {
  receiving: {
    grants: {
      view: 'goldReceiving.view',
      file: 'goldReceiving.print',
      withdraw: 'goldReceiving.edit',
    },
    owner: async (ctx, ref, grant) => {
      const doc = await goldReceivingReceiptRepository.getById(ref, scopeSelector(ctx, grant));
      return { branchId: doc.branchId, title: `signed receiving ${doc.receiptNumber}` };
    },
  },
  delivery: {
    grants: {
      view: 'goldDelivery.view',
      file: 'goldDelivery.print',
      withdraw: 'goldDelivery.edit',
    },
    owner: async (ctx, ref, grant) => {
      const doc = await goldDeliveryReceiptRepository.getById(ref, scopeSelector(ctx, grant));
      return { branchId: doc.branchId, title: `signed delivery ${doc.receiptNumber}` };
    },
  },
  transfer: {
    grants: {
      view: 'goldTransfer.view',
      file: 'goldTransfer.print',
      withdraw: 'goldTransfer.edit',
    },
    owner: async (ctx, ref, grant) => {
      const doc = await goldTransferRepository.getById(ref, scopeSelector(ctx, grant));
      return { branchId: doc.branchId, title: `signed transfer ${doc.transferNumber}` };
    },
  },
  controlReport: {
    grants: {
      view: 'goldReport.view',
      file: 'goldReport.fileSigned',
      withdraw: 'goldReport.fileSigned',
    },
    // The report is figures for a branch (or for the whole company), not a record: its signed copy
    // is filed into the branch the caller is working in.
    owner: async (ctx, ref) => {
      const branchId = ctx.activeBranchId ?? currentBranchId(ctx);
      return {
        branchId: branchId === null ? null : new Types.ObjectId(branchId),
        title: `signed control report ${ref}`,
      };
    },
  },
};
