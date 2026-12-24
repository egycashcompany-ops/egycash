// Operations' banks as Marketing's client registry reads them (ADR-048): read only, the retired ones
// too, with each bank's branches, whose pricing areas Marketing keeps.
import { registerClientSource } from '../../platform/clients';
import { operationsBankBranchRepository } from './bank-branches/bank-branch.repository';
import { operationsBankRepository } from './banks/bank.repository';

/** The area for accounts, or the operations one when that is empty: a hint to whoever sets the price. */
const areaTextOf = (branch: {
  opsAreaName: string | null;
  financeAreaName: string | null;
}): string | null => branch.financeAreaName?.trim() || branch.opsAreaName?.trim() || null;

export const registerOperationsClientSource = (): void => {
  registerClientSource({
    key: 'operationsBank',
    rows: async () =>
      (await operationsBankRepository.allLive()).map((bank) => ({
        id: String(bank._id),
        name: { ar: bank.name.ar, en: bank.name.en },
        kind: 'bank',
        isActive: bank.isActive,
      })),
    branchesOf: async (bankId) =>
      (await operationsBankBranchRepository.liveOfBank(bankId)).map((branch) => ({
        id: String(branch._id),
        name: branch.name,
        code: branch.code,
        areaText: areaTextOf(branch),
        isActive: branch.isActive,
      })),
  });
};
