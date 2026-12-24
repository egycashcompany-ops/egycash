// A contract as the register and its own page show it (design §9).
import {
  cairoYmd,
  latestMarketingTableOn,
  marketingCoversDay,
  type MarketingContractDetailDto,
  type MarketingContractDto,
} from '@ecms/contracts';
import { type AuthContext } from '../../../shared/types';
import { marketingClientService } from '../clients';
import { marketingServices } from '../lists';
import {
  toMarketingAnnexDto,
  toMarketingContractDto,
  type ContractFacts,
} from '../marketing.mappers';
import { endWarningDays } from '../marketing.settings';
import { contractTables } from '../price-tables/contract-tables';
import { contractAgreement } from '../shared/agreement-kinds';
import { isInForce } from '../shared/agreement-papers';
import { agreementView } from '../shared/agreement-view';
import { contractDatesOf, type MarketingContractDoc } from './contract.model';

/** What these contracts name, read once for them all. */
export const contractFacts = async (
  contracts: readonly MarketingContractDoc[],
): Promise<ContractFacts> => {
  const [clients, services, leadDays] = await Promise.all([
    marketingClientService.byIds(contracts.map((contract) => String(contract.clientId))),
    marketingServices.byIds(contracts.flatMap((contract) => contract.serviceIds.map(String))),
    endWarningDays(),
  ]);
  return {
    clients,
    services: new Map(services.map((service) => [String(service._id), service])),
    today: cairoYmd(new Date()),
    leadDays,
  };
};

export const contractDto = async (contract: MarketingContractDoc): Promise<MarketingContractDto> =>
  toMarketingContractDto(contract, await contractFacts([contract]));

export const contractDetail = async (
  contract: MarketingContractDoc,
  ctx: AuthContext,
): Promise<MarketingContractDetailDto> => {
  const [facts, view, { annexes, tables }] = await Promise.all([
    contractFacts([contract]),
    agreementView(contractAgreement, contract, contract, ctx),
    contractTables(contract),
  ]);
  const pricesToday =
    isInForce(contract.status) && marketingCoversDay(contractDatesOf(contract), facts.today)
      ? latestMarketingTableOn(tables, facts.today)
      : null;
  const shown = <T>(text: T | null): T | null => (view.pricesShown ? text : null);
  return {
    ...toMarketingContractDto(contract, facts),
    ...view,
    terminationReason: contract.terminationReason,
    renewal: {
      mode: contract.renewal.mode,
      noticeDays: contract.renewal.noticeDays,
      increaseBasisPoints: contract.renewal.increaseBasisPoints,
      note: shown(contract.renewal.note),
    },
    vatBasisPoints: contract.vatBasisPoints,
    paymentTerms: shown(contract.paymentTerms),
    penalties: shown(contract.penalties),
    notes: shown(contract.notes),
    ourSignatory: contract.ourSignatory,
    clientSignatories: contract.clientSignatories,
    annexes: annexes.map((annex) =>
      toMarketingAnnexDto(
        annex,
        tables.find((table) => table.annexId === String(annex._id))?.id ?? null,
      ),
    ),
    tables: tables.map(({ id, annexId, annexNo, status, effectiveFrom, activationNo }) => ({
      id,
      annexId,
      annexNo,
      status,
      effectiveFrom,
      activationNo,
      inForceToday: id === pricesToday?.id,
    })),
  };
};
