// The two tables of a price table's page (design §5.7, §10), as the owner's approved drawing has them:
// the accounting units, and the prices, a row per group of areas and a column per unit. What differs from
// the table this one was copied from carries «كان …» beside it.
import { type ReactNode } from 'react';
import {
  type MarketingPriceRow,
  type MarketingPriceTableDto,
  type MarketingPriceUnit,
  type MarketingPrices,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { formatNumber, localized } from '../../../shared/lib/format';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { RowActions } from '../../../shared/ui/RowActions';
import { EditIcon, PlusIcon, TrashIcon } from '../../../shared/ui/icons';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import {
  baseRow,
  baseUnit,
  coveredInside,
  joined,
  lineTexts,
  priceText,
  removedSince,
  routeText,
  rowTitle,
  unitTexts,
  unpricedAreas,
  was,
  type PriceWords,
} from '../lib/price-table';

const P = 'marketing.prices';

interface PriceCardProps {
  table: MarketingPriceTableDto;
  /** The table as it stands on the screen, saved or not. */
  prices: MarketingPrices;
  words: PriceWords;
  /** Undefined for a table that is only read. */
  edit?: {
    /** As many as a table takes; the card says so once it holds them. */
    max: number;
    /** The table is being saved or sent: nothing of it is changed until that has answered. */
    busy: boolean;
    onAdd: () => void;
    onEdit: (key: string) => void;
    onRemove: (key: string) => void;
  };
}

/** A text, and what it was in the table this one was copied from. */
const Changed = ({ was: before }: { was: string | null }): JSX.Element | null => {
  const t = useT();
  return before === null ? null : (
    <Badge size="sm" tone="warning">
      <span data-price-was="">{t(`${P}.was`, { value: before })}</span>
    </Badge>
  );
};

const NewItem = (): JSX.Element => {
  const t = useT();
  return (
    <Badge size="sm" tone="info">
      {t(`${P}.new`)}
    </Badge>
  );
};

const RowButtons = ({
  name,
  busy,
  onEdit,
  onRemove,
}: {
  name: string;
  busy: boolean;
  onEdit: () => void;
  onRemove: () => void;
}): JSX.Element => {
  const t = useT();
  return (
    <RowActions always className="justify-end">
      <Button
        size="icon"
        variant="ghost"
        aria-label={`${t('common.edit')} — ${name}`}
        title={t('common.edit')}
        disabled={busy}
        onClick={onEdit}
      >
        <EditIcon className="h-4 w-4" />
      </Button>
      <Button
        size="icon"
        variant="ghost"
        aria-label={`${t('common.delete')} — ${name}`}
        title={t('common.delete')}
        disabled={busy}
        onClick={onRemove}
      >
        <TrashIcon className="h-4 w-4" />
      </Button>
    </RowActions>
  );
};

/** Why nothing more can be added. */
const Full = ({ text }: { text: string }): JSX.Element => (
  <p className="px-4 py-3 text-sm text-slate-500 dark:text-slate-400">{text}</p>
);

/** What the copy had and this table has no more. */
const Removed = ({ names, words }: { names: readonly string[]; words: PriceWords }): ReactNode =>
  names.length === 0 ? null : (
    <p className="px-4 py-3 text-sm text-amber-700 dark:text-amber-400">
      {words.t(`${P}.removed`, { names: joined(names, words.locale) })}
    </p>
  );

export const PriceUnitsCard = ({ table, prices, words, edit }: PriceCardProps): JSX.Element => {
  const t = useT();
  const column = (
    field: 'measure' | 'size' | 'currencies' | 'fraction',
  ): Column<MarketingPriceUnit> => ({
    key: field,
    header: t(`${P}.columns.${field}`),
    render: (unit) => {
      const now = unitTexts(unit, words)[field];
      const before = baseUnit(table.base, unit.key);
      return (
        <span className="inline-flex flex-wrap items-center gap-2">
          <span>{now}</span>
          <Changed was={was(now, before === null ? null : unitTexts(before, words)[field])} />
        </span>
      );
    },
  });
  const columns: Column<MarketingPriceUnit>[] = [
    {
      key: 'name',
      header: t(`${P}.columns.unit`),
      render: (unit) => {
        const before = baseUnit(table.base, unit.key);
        return (
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="font-medium" dir="auto">
              {unit.name}
            </span>
            {table.base !== null && before === null && <NewItem />}
            <Changed was={was(unit.name, before?.name)} />
          </span>
        );
      },
    },
    column('measure'),
    column('size'),
    column('currencies'),
    column('fraction'),
    ...(edit === undefined
      ? []
      : [
          {
            key: 'actions',
            header: t('common.actions'),
            align: 'end' as const,
            render: (unit: MarketingPriceUnit) => (
              <RowButtons
                name={unit.name}
                busy={edit.busy}
                onEdit={() => edit.onEdit(unit.key)}
                onRemove={() => edit.onRemove(unit.key)}
              />
            ),
          },
        ]),
  ];
  return (
    <Card>
      <CardHeader
        title={t(`${P}.sections.units`)}
        {...(edit === undefined
          ? {}
          : {
              actions: (
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<PlusIcon className="h-4 w-4" />}
                  disabled={edit.busy || prices.units.length >= edit.max}
                  onClick={edit.onAdd}
                >
                  {t(`${P}.unit.add`)}
                </Button>
              ),
            })}
      />
      <CardBody padded={false}>
        <DataTable
          embedded
          columns={columns}
          rows={prices.units}
          rowKey={(unit) => unit.key}
          empty={<EmptyState title={t(`${P}.noUnits`)} />}
        />
      </CardBody>
      {edit !== undefined && prices.units.length >= edit.max && (
        <Full text={t(`${P}.unit.full`, { max: formatNumber(edit.max, words.locale) })} />
      )}
      <Removed names={removedSince(table.base, prices, words).units} words={words} />
    </Card>
  );
};

export const PriceRowsCard = ({ table, prices, words, edit }: PriceCardProps): JSX.Element => {
  const t = useT();
  const { locale } = words;
  const services = table.services.filter((service) =>
    prices.rows.some((row) => row.serviceId === service.id),
  );
  // A service has a column only where the rows name several, now or in the table they were copied from.
  const severalServices =
    new Set(
      prices.rows.flatMap((row) => [
        row.serviceId,
        baseRow(table.base, row.key)?.serviceId ?? row.serviceId,
      ]),
    ).size > 1;
  const hasFixed =
    prices.rows.some((row) => row.fixed !== null) ||
    table.base?.rows.some((row) => row.fixed !== null) === true;

  /** A cell's price, what it was, and the least it counts. */
  const priceCell = (row: MarketingPriceRow, unit: MarketingPriceUnit): ReactNode => {
    const line = row.lines.find((item) => item.unitKey === unit.key);
    const before = baseRow(table.base, row.key)?.lines.find((item) => item.unitKey === unit.key);
    const now = line === undefined ? null : lineTexts(line, words);
    const old = before === undefined ? null : lineTexts(before, words);
    if (now === null) {
      return old === null ? '—' : <Changed was={old.price} />;
    }
    return (
      <span className="block">
        <span className="flex flex-wrap items-center gap-2">
          <span className="tabular-nums">{now.price}</span>
          <Changed was={was(now.price, old?.price)} />
        </span>
        {(now.minimum !== null || (old !== null && old.minimum !== null)) && (
          <span className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>{now.minimum ?? t(`${P}.noMinimum`)}</span>
            {old !== null && (
              <Changed
                was={was(now.minimum ?? t(`${P}.noMinimum`), old.minimum ?? t(`${P}.noMinimum`))}
              />
            )}
          </span>
        )}
      </span>
    );
  };

  const columns: Column<MarketingPriceRow>[] = [
    {
      key: 'areas',
      header: t(`${P}.columns.areas`),
      render: (row) => {
        const before = baseRow(table.base, row.key);
        const route = routeText(row.route, words);
        const inside = coveredInside(row, prices, words.areas);
        return (
          <span className="block">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-medium" dir="auto">
                {rowTitle(row, words)}
              </span>
              {table.base !== null && before === null && <NewItem />}
              {/* A row without a name is called by its areas, whose change is said below. */}
              {before !== null && before.name.trim() !== '' && (
                <Changed was={was(row.name.trim(), before.name.trim())} />
              )}
            </span>
            {row.name.trim() !== '' && (
              <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">
                {route}
              </span>
            )}
            {inside.length > 0 && (
              <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">
                {t(`${P}.covers`, {
                  areas: joined(
                    inside.map((area) => localized(area.name, locale)),
                    locale,
                  ),
                })}
              </span>
            )}
            {before !== null && was(route, routeText(before.route, words)) !== null && (
              <span className="mt-1 block">
                <Changed was={routeText(before.route, words)} />
              </span>
            )}
          </span>
        );
      },
    },
    ...(severalServices
      ? [
          {
            key: 'service',
            header: t(`${P}.row.service`),
            render: (row: MarketingPriceRow) => {
              const name = (id: string): string => {
                const service = table.services.find((item) => item.id === id);
                return service === undefined
                  ? t(`${P}.serviceNotInContract`)
                  : localized(service.name, locale);
              };
              const before = baseRow(table.base, row.key);
              return (
                <span className="flex flex-wrap items-center gap-2">
                  <span>{name(row.serviceId)}</span>
                  <Changed
                    was={before === null ? null : was(name(row.serviceId), name(before.serviceId))}
                  />
                </span>
              );
            },
          },
        ]
      : []),
    ...prices.units.map((unit) => ({
      key: `unit-${unit.key}`,
      header: unit.name,
      render: (row: MarketingPriceRow) => priceCell(row, unit),
    })),
    ...(hasFixed
      ? [
          {
            key: 'fixed',
            header: t(`${P}.row.fixedAmount`),
            render: (row: MarketingPriceRow) => {
              const text = (of: MarketingPriceRow | null): string =>
                of?.fixed == null ? '—' : priceText(of.fixed.amount, of.fixed.currencyId, words);
              const before = baseRow(table.base, row.key);
              return (
                <span className="flex flex-wrap items-center gap-2">
                  <span className="tabular-nums">{text(row)}</span>
                  <Changed was={before === null ? null : was(text(row), text(before))} />
                </span>
              );
            },
          },
        ]
      : []),
    ...(edit === undefined
      ? []
      : [
          {
            key: 'actions',
            header: t('common.actions'),
            align: 'end' as const,
            render: (row: MarketingPriceRow) => (
              <RowButtons
                name={rowTitle(row, words)}
                busy={edit.busy}
                onEdit={() => edit.onEdit(row.key)}
                onRemove={() => edit.onRemove(row.key)}
              />
            ),
          },
        ]),
  ];

  // Said once a service has a price: a table still empty has every area without one.
  const unpriced = services.flatMap((service) => {
    const areas = unpricedAreas(prices, service.id, words.areas);
    return areas.length === 0 ? [] : [{ service, areas }];
  });
  return (
    <Card>
      <CardHeader
        title={t(`${P}.sections.rows`)}
        {...(edit === undefined
          ? {}
          : {
              actions: (
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<PlusIcon className="h-4 w-4" />}
                  disabled={edit.busy || prices.rows.length >= edit.max}
                  onClick={edit.onAdd}
                >
                  {t(`${P}.row.add`)}
                </Button>
              ),
            })}
      />
      <CardBody padded={false}>
        <DataTable
          embedded
          columns={columns}
          rows={prices.rows}
          rowKey={(row) => row.key}
          empty={<EmptyState title={t(`${P}.noRows`)} />}
        />
      </CardBody>
      {edit !== undefined && prices.rows.length >= edit.max && (
        <Full text={t(`${P}.row.full`, { max: formatNumber(edit.max, locale) })} />
      )}
      <Removed names={removedSince(table.base, prices, words).rows} words={words} />
      {unpriced.map(({ service, areas }) => (
        <p
          key={service.id}
          className="px-4 py-3 text-sm text-amber-700 dark:text-amber-400"
          data-unpriced-areas={areas.length}
        >
          {t(services.length > 1 ? `${P}.unpricedOf` : `${P}.unpriced`, {
            count: formatNumber(areas.length, locale),
            service: localized(service.name, locale),
            areas: joined(
              areas.map((area) => localized(area.name, locale)),
              locale,
            ),
          })}
        </p>
      ))}
    </Card>
  );
};
