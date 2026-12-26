import { MARKETING_PRICED_LINES } from '@ecms/contracts';
import { type MarketingContractDoc } from '../contracts/contract.model';
import { marketingServices } from '../lists';

/** The contract's services that take price rows: those of a line the rule reads yet (§5.7). */
export const pricedServiceIds = async (contract: MarketingContractDoc): Promise<string[]> => {
  const services = await marketingServices.byIds(contract.serviceIds.map(String));
  return services
    .filter((service) => MARKETING_PRICED_LINES.includes(service.line))
    .map((service) => String(service._id));
};
