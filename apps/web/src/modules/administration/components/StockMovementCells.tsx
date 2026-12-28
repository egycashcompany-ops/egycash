// What the movements' register and an item's card draw alike of a movement (P5.W6b), and what both cards
// and the register say of a period that the server would refuse. The integrity report names its documents,
// its items and its stores by the same two cells. Over their tables, both cards say whose store it is.
import { Link } from 'react-router-dom';
import {
  ADMINISTRATION_STOCK_RANGE_MAX_DAYS,
  type AdministrationStockDirection,
  type AdministrationStockMovementDto,
  type AdministrationWarehouseCardDto,
  type Locale,
  type LocalizedString,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { Badge } from '../../../shared/ui/Badge';
import { formatNumber, localized } from '../../../shared/lib/format';
import {
  STOCK_MOVEMENT_TONE,
  stockDocumentPath,
  stockReasonKey,
  type StockRangeProblem,
} from '../lib/stock-view';

const P = 'administration.stock';

const useLocale = (): Locale => useAppSelector((state): Locale => state.locale.locale);

/** A code or a number, whole on its line and in its own direction. */
export const StockCode = ({ value }: { value: string | null }): JSX.Element =>
  value === null ? (
    <>—</>
  ) : (
    <span className="whitespace-nowrap font-mono text-xs" dir="ltr">
      {value}
    </span>
  );

/** A document's number: a link to its record where there is a path to it, else text. */
export const DocumentNumber = ({
  path,
  number,
}: {
  path: string | null;
  number: string;
}): JSX.Element =>
  path === null ? (
    <StockCode value={number} />
  ) : (
    <Link
      to={path}
      dir="ltr"
      className="whitespace-nowrap font-mono text-xs text-brand-700 hover:underline dark:text-brand-300"
    >
      {number}
    </Link>
  );

/** The document that moved the stock: a link where the reader may open it, else its number. */
export const MovementDocument = ({
  document,
}: Pick<AdministrationStockMovementDto, 'document'>): JSX.Element => (
  <DocumentNumber path={stockDocumentPath(document)} number={document.number} />
);

export const MovementKind = ({
  kind,
}: Pick<AdministrationStockMovementDto, 'kind'>): JSX.Element => {
  const t = useT();
  return (
    <Badge size="sm" tone={STOCK_MOVEMENT_TONE[kind]} className="whitespace-nowrap">
      {t(`${P}.kind.${kind}`)}
    </Badge>
  );
};

/** Two stores may share a name, so the code stands under it. */
export const NameOverCode = ({
  name,
  code,
}: {
  name: LocalizedString;
  code: string | null;
}): JSX.Element => {
  const locale = useLocale();
  return (
    <>
      <span className="block min-w-36">{localized(name, locale)}</span>
      <span className="block text-xs text-slate-500 dark:text-slate-400">
        <span dir="ltr" className="whitespace-nowrap font-mono">
          {code}
        </span>
      </span>
    </>
  );
};

export const MovementWarehouse = ({
  warehouseName,
  warehouseCode,
}: Pick<AdministrationStockMovementDto, 'warehouseCode' | 'warehouseName'>): JSX.Element =>
  warehouseName === null ? <>—</> : <NameOverCode name={warehouseName} code={warehouseCode} />;

export const MovementReason = ({
  kind,
  reasonCode,
  reason,
}: Pick<AdministrationStockMovementDto, 'kind' | 'reason' | 'reasonCode'>): JSX.Element => {
  const t = useT();
  const word = stockReasonKey(reasonCode, kind);
  if (word === null && reason === null) return <>—</>;
  return (
    <span className="flex max-w-xs flex-col gap-0.5 leading-tight">
      {word !== null && <span>{t(word)}</span>}
      {reason !== null && (
        <span className="text-xs text-slate-500 dark:text-slate-400">
          <span dir="auto">{reason}</span>
        </span>
      )}
    </span>
  );
};

/** What moved, under the direction it moved in. */
export const MovedQty = ({
  movement,
  direction,
}: {
  movement: Pick<AdministrationStockMovementDto, 'direction' | 'qty'>;
  direction: AdministrationStockDirection;
}): JSX.Element => {
  const locale = useLocale();
  return movement.direction === direction ? (
    <span className="whitespace-nowrap tabular-nums">{formatNumber(movement.qty, locale)}</span>
  ) : (
    <>—</>
  );
};

/** The store of a card, by its code and its branch too: the bar says its name alone, which two may share. */
export const CardWarehouse = ({
  warehouse: { code, name, branchName },
}: Pick<AdministrationWarehouseCardDto, 'warehouse'>): JSX.Element => {
  const locale = useLocale();
  return (
    <p
      className="flex flex-wrap items-center gap-x-2 text-sm font-medium text-slate-800 dark:text-slate-100"
      data-card-warehouse=""
    >
      <span>{localized(name, locale)}</span>
      <StockCode value={code} />
      {branchName !== null && <span>— {localized(branchName, locale)}</span>}
    </p>
  );
};

/** Why a period is not asked for, or undefined where it is: said in the table's place and on the buttons. */
export const useStockRangeWords = (problem: StockRangeProblem | null): string | undefined => {
  const t = useT();
  const locale = useLocale();
  if (problem === null) return undefined;
  return problem === 'order'
    ? t(`${P}.movements.rangeOrder`)
    : t(`${P}.movements.rangeTooLong`, {
        max: formatNumber(ADMINISTRATION_STOCK_RANGE_MAX_DAYS, locale),
      });
};

export const StockRangeRefused = ({ words }: { words: string }): JSX.Element => (
  <p
    role="alert"
    className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
  >
    {words}
  </p>
);
