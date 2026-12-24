// ATM's banks as Marketing's client registry reads them (ADR-048): read only, the archived ones too.
import { registerClientSource } from '../../platform/clients';
import { atmBankService } from './catalogs/bank.service';

export const registerAtmClientSource = (): void => {
  registerClientSource({
    key: 'atmBank',
    rows: async () =>
      (await atmBankService.list()).map((bank) => ({
        id: String(bank._id),
        name: { ar: bank.name.ar, en: bank.name.en },
        kind: 'bank',
        isActive: bank.isActive,
      })),
  });
};
