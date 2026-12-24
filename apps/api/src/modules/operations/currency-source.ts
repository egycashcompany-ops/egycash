// Operations' currencies as Marketing's prices read them (docs/12-planning/marketing-module-design.md
// §5.2): read only, the retired ones too, in the catalog's order. The live codes are the old program's
// numbers, so which one is the pound is told as the boards tell it.
import { currencyKind } from '@ecms/contracts';
import { registerCurrencySource } from '../../platform/currencies';
import { operationsCurrencyRepository } from './currencies/currency.repository';
import { byCatalogOrder } from './currencies/currency.service';

export const registerOperationsCurrencySource = (): void => {
  registerCurrencySource(async () =>
    (await operationsCurrencyRepository.listAll()).sort(byCatalogOrder).map((currency) => ({
      id: String(currency._id),
      code: currency.code,
      name: currency.name,
      isActive: currency.isActive,
      isPound: currencyKind(currency) === 'pound',
    })),
  );
};
