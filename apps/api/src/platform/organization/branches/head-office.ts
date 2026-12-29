// Which branch is the head office (org-chart design §12).
//
// «المهندسين (المقر الرئيسي) ليه هيكل .. وباقى الأفرع ليهم هيكل مختلف». Nothing in the system said which
// branch that is, so the branch now carries it. The company numbers its branches 010, 020 … and the
// head office is 010; the code is read ONCE, to set the mark, and never again: a branch given another
// code or name later stays the head office.
import { logger } from '../../../infrastructure/logging/logger';
import { BranchModel } from './branch.model';

const HEAD_OFFICE_CODE = '010';

/** Idempotent, at boot, before HR divides the chart. A company with no branch 010 keeps one structure. */
export const markHeadOffice = async (): Promise<void> => {
  try {
    if ((await BranchModel.exists({ isHeadOffice: true, isDeleted: false })) !== null) return;
    const marked = await BranchModel.updateOne(
      { code: HEAD_OFFICE_CODE, isDeleted: false },
      { $set: { isHeadOffice: true } },
    ).exec();
    if (marked.modifiedCount > 0)
      logger.info({ code: HEAD_OFFICE_CODE }, 'branches: head office marked');
  } catch (error) {
    // The chart keeps one structure until the next start.
    logger.warn({ err: error }, 'branches: the head office could not be marked');
  }
};
