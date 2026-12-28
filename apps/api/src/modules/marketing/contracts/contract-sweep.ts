// The daily task `marketing.contractsEnding` (design §7.1, §12.2 M2.5): the holders of
// `marketingContract.sign` are told once for each end of a term, from the notice the contract asks for
// and the setting's days before it. One that renews by itself is told of again before each later term
// ends, until a renewal annex moves its end.
//
// IT ONLY NOTIFIES. The notice's key names the contract and that day, so a rerun, a retry and every
// later morning send nothing again, and a morning no run took place is made good by the next one.
import { cairoYmd, marketingContractStanding, marketingTermEndsOn } from '@ecms/contracts';
import { runDailySweep } from '../../../shared/base/daily-sweep';
import { endWarningDays } from '../marketing.settings';
import { sendTermEnding } from '../shared/agreement-notices';
import { contractDatesOf, type MarketingContractDoc } from './contract.model';
import { marketingContractRepository as repository } from './contract.repository';

const PAGE = 100;

type Swept = 'told' | 'notDue' | 'movedOn';

/** The end of the term it is about to end, or null when there is nothing to tell yet. */
const endingOn = (
  contract: MarketingContractDoc,
  today: string,
  leadDays: number,
): string | null => {
  const dates = contractDatesOf(contract);
  const standing = marketingContractStanding(
    { ...dates, status: contract.status, noticeDays: contract.renewal.noticeDays },
    today,
    leadDays,
  );
  return standing === 'endingSoon' ? marketingTermEndsOn(dates, today) : null;
};

/** One run over every active contract, at `now`: one instant, so one Cairo day for the whole run. */
export const sweepContractsEnding = async (now: Date = new Date()): Promise<void> => {
  const today = cairoYmd(now);
  const leadDays = await endWarningDays();
  await runDailySweep<MarketingContractDoc, Swept>({
    module: 'marketing',
    name: 'the contracts sweep',
    noun: 'contract',
    idField: 'contractId',
    counts: { told: 0, notDue: 0, movedOn: 0 },
    pageSize: PAGE,
    pageAfter: (lastId) => repository.activeAfter(lastId, PAGE),
    sweep: async (read) => {
      if (endingOn(read, today, leadDays) === null) return 'notDue';
      // Read again just before it is told of: it may have been renewed or ended since its page.
      const contract = await repository.findById(String(read._id));
      const endsOn = contract === null ? null : endingOn(contract, today, leadDays);
      if (contract === null || endsOn === null) return 'movedOn';
      await sendTermEnding(contract, endsOn);
      return 'told';
    },
  });
};
