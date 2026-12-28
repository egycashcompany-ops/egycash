// An annex as its own page shows it (design §9), beside the contract it changes.
import { type MarketingAnnexDetailDto } from '@ecms/contracts';
import { type AuthContext } from '../../../shared/types';
import { contractDto } from '../contracts/contract-view';
import { marketingContractRepository } from '../contracts/contract.repository';
import { toMarketingAnnexDto } from '../marketing.mappers';
import { marketingPriceTableRepository } from '../price-tables/price-table.repository';
import { annexAgreement } from '../shared/agreement-kinds';
import { agreementView } from '../shared/agreement-view';
import { type MarketingAnnexDoc } from './annex.model';

export const annexDetail = async (
  annex: MarketingAnnexDoc,
  ctx: AuthContext,
): Promise<MarketingAnnexDetailDto> => {
  const contract = await marketingContractRepository.getById(String(annex.contractId));
  const [view, table, contractRow] = await Promise.all([
    agreementView(annexAgreement, annex, contract, ctx),
    marketingPriceTableRepository.ofDocument(contract._id, annex._id),
    contractDto(contract),
  ]);
  return {
    ...toMarketingAnnexDto(annex, table === null ? null : String(table._id)),
    ...view,
    notes: view.pricesShown ? annex.notes : null,
    contract: contractRow,
  };
};
