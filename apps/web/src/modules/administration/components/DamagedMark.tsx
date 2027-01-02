// That some of what a stock return brought back is damaged (P6.W4a), on its row of the register and on its
// issue's record. A badge in amber, which warns: what is damaged stands on the store's balance until a
// write-off takes it off.
import { useT } from '../../../platform/localization/useT';
import { Badge } from '../../../shared/ui/Badge';

export const DamagedMark = (): JSX.Element => {
  const t = useT();
  return (
    <Badge size="sm" tone="warning" className="whitespace-nowrap">
      {t('administration.stockReturns.hasDamaged')}
    </Badge>
  );
};
