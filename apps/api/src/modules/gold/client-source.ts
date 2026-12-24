// The owners of the metal in the vault as Marketing's client registry reads them (ADR-048): read
// only, the inactive ones too. Gold keeps one name, which fills both languages.
import { type ClientKind, type GoldCompanyType } from '@ecms/contracts';
import { registerClientSource } from '../../platform/clients';
import { goldCompanyRepository } from './companies/company.repository';

const KIND: Record<GoldCompanyType, ClientKind> = {
  company: 'company',
  fund: 'fund',
  institution: 'other',
};

export const registerGoldClientSource = (): void => {
  registerClientSource({
    key: 'goldCompany',
    rows: async () =>
      (await goldCompanyRepository.allLive()).map((company) => ({
        id: String(company._id),
        name: { ar: company.name, en: company.name },
        kind: KIND[company.type],
        isActive: company.status === 'active',
      })),
  });
};
