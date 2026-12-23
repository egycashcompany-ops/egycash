// What the gold vault tells the company-wide screens (docs/12-planning/executive-module-design.md
// §4). One vault, so nothing here is split by branch. Weights are grams.
import { addDaysYmd, ymdToUtcDate } from '@ecms/contracts';
import {
  companyReading,
  registerCompanyFigures,
  type CompanyFiguresWindow,
} from '../../platform/company-figures';
import { goldBarRepository } from './bars/bar.repository';
import { goldDeliveryReceiptRepository } from './delivery/delivery-receipt.repository';
import { goldReceivingReceiptRepository } from './receiving/receiving-receipt.repository';

/** Confirmed receipts of the period: a draft moved nothing, and a reverted one put it back. */
const confirmedOver = ({ from, to }: CompanyFiguresWindow) => ({
  status: 'confirmed' as const,
  receiptDate: { $gte: ymdToUtcDate(from), $lt: ymdToUtcDate(addDaysYmd(to, 1)) },
});

export const registerGoldCompanyFigures = (): void => {
  registerCompanyFigures({
    moduleId: 'gold',
    keys: ['goldHeld', 'goldBars'],
    read: async () => {
      const inVault = { status: 'in_vault' as const };
      const [weight, bars] = await Promise.all([
        goldBarRepository.sumOf('weight', inVault),
        goldBarRepository.count(inVault),
      ]);
      return [companyReading('goldHeld', weight), companyReading('goldBars', bars)];
    },
  });
  registerCompanyFigures({
    moduleId: 'gold',
    keys: ['goldReceived', 'goldDelivered'],
    read: async (window) => {
      const [received, delivered] = await Promise.all([
        goldReceivingReceiptRepository.sumOf('totalWeight', confirmedOver(window)),
        goldDeliveryReceiptRepository.sumOf('totalWeight', confirmedOver(window)),
      ]);
      return [companyReading('goldReceived', received), companyReading('goldDelivered', delivered)];
    },
  });
};
