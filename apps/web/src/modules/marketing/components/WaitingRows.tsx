// «ربط العملاء» (marketing-module-design §5.2): every row of the three lists other modules keep —
// Operations' banks, ATM's banks, Gold's companies — that no client holds yet, each with what to do
// about it. A row whose name is a client's offers that client in one press; any row can be linked to
// another client, or become a new one with its name and kind filled in. Nothing links by itself.
//
// The lists are short, so the server answers every waiting row at once; a list that did not answer is
// named above the table. Linking takes `marketingClient.edit`, a new client `.create`.
import { useState } from 'react';
import { type Locale, type MarketingUnlinkedRowDto } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { errorMessage } from '../../../shared/lib/errors';
import { localized } from '../../../shared/lib/format';
import { StatusBadge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { BOARD_TABLE_FILL } from '../../../shared/ui/board-scroll';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { DataTable, type Column } from '../../../shared/ui/DataTable';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useAddClientLink, useUnlinkedRows } from '../api/clients-queries';
import { ClientFormDialog } from './ClientFormDialog';
import { LinkToClientDialog } from './LinkToClientDialog';
import { UnavailableSources } from './UnavailableSources';

const rowKey = (row: MarketingUnlinkedRowDto): string => `${row.source}:${row.sourceId}`;

export const WaitingRows = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const mayLink = can('marketingClient.edit');
  const mayCreate = can('marketingClient.create');
  const { data, isLoading, isError, error, refetch } = useUnlinkedRows();
  const [linking, setLinking] = useState<MarketingUnlinkedRowDto | null>(null);
  const [creating, setCreating] = useState<MarketingUnlinkedRowDto | null>(null);
  const add = useAddClientLink();
  const sending = add.isPending ? add.variables : undefined;

  type Suggested = NonNullable<MarketingUnlinkedRowDto['suggestedClient']>;
  const toSuggested = (client: Suggested): string =>
    t('marketing.linking.toSuggested', {
      client: `${localized(client.name, locale)} — ${client.code}`,
    });
  const linkToSuggested = async (
    row: MarketingUnlinkedRowDto,
    client: Suggested,
  ): Promise<void> => {
    try {
      await add.mutateAsync({
        id: client.id,
        body: { source: row.source, sourceId: row.sourceId, version: client.version },
      });
      toast.success(t('marketing.linking.linked'));
    } catch (failure) {
      toast.error(errorMessage(failure, locale));
    }
  };

  const columns: Column<MarketingUnlinkedRowDto>[] = [
    {
      key: 'name',
      header: t('marketing.linking.columns.name'),
      render: (row) => localized(row.name, locale),
    },
    {
      key: 'source',
      header: t('marketing.linking.columns.source'),
      render: (row) => t(`marketing.sources.${row.source}`),
    },
    {
      key: 'kind',
      header: t('marketing.clients.fields.kind'),
      render: (row) => t(`marketing.kinds.${row.kind}`),
    },
    {
      key: 'status',
      header: t('marketing.linking.columns.status'),
      render: (row) => (
        <StatusBadge
          tone={row.isActive ? 'success' : 'neutral'}
          label={t(row.isActive ? 'marketing.status.active' : 'marketing.status.inactive')}
        />
      ),
    },
    ...(mayLink || mayCreate
      ? [
          {
            key: 'actions',
            header: t('common.actions'),
            align: 'end',
            render: (row: MarketingUnlinkedRowDto) => {
              const { suggestedClient } = row;
              const about = localized(row.name, locale);
              return (
                <span className="flex flex-wrap items-center justify-end gap-2">
                  {mayLink && suggestedClient !== null && (
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`${toSuggested(suggestedClient)} — ${about}`}
                      loading={
                        sending?.body.source === row.source &&
                        sending.body.sourceId === row.sourceId
                      }
                      disabled={add.isPending}
                      onClick={() => void linkToSuggested(row, suggestedClient)}
                      data-marketing-suggested={suggestedClient.code}
                    >
                      {toSuggested(suggestedClient)}
                    </Button>
                  )}
                  {mayLink && (
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`${t('marketing.linking.toOther')} — ${about}`}
                      disabled={add.isPending}
                      onClick={() => setLinking(row)}
                    >
                      {t('marketing.linking.toOther')}
                    </Button>
                  )}
                  {mayCreate && (
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`${t('marketing.linking.asNew')} — ${about}`}
                      disabled={add.isPending}
                      onClick={() => setCreating(row)}
                    >
                      {t('marketing.linking.asNew')}
                    </Button>
                  )}
                </span>
              );
            },
          } satisfies Column<MarketingUnlinkedRowDto>,
        ]
      : []),
  ];

  const unavailable = data?.unavailable ?? [];
  return (
    <>
      <UnavailableSources sources={unavailable} />
      <div className={BOARD_TABLE_FILL}>
        <DataTable
          columns={columns}
          rows={data?.rows ?? []}
          rowKey={rowKey}
          loading={isLoading}
          error={isError ? error : undefined}
          onRetry={() => void refetch()}
          empty={
            <EmptyState
              title={t(
                unavailable.length === 0
                  ? 'marketing.linking.empty'
                  : 'marketing.linking.emptyPart',
              )}
            />
          }
          stickyHead
        />
      </div>
      {mayLink && <LinkToClientDialog row={linking} onClose={() => setLinking(null)} />}
      {mayCreate && (
        <ClientFormDialog
          open={creating !== null}
          onClose={() => setCreating(null)}
          client={null}
          row={creating}
        />
      )}
    </>
  );
};
