// Where a client stands in the lists other modules keep (marketing-module-design §5.2): its rows in
// Operations' banks, ATM's banks and Gold's companies, each read from its own list. A list that did not
// answer says so and proves nothing about its row; a row deleted from its list says that, and its link
// can be removed. Linking and unlinking are edits of the client, so each carries its version.
import { useEffect, useState } from 'react';
import {
  CLIENT_SOURCES,
  MARKETING_CLIENT_MAX_LINKS,
  type ClientSourceKey,
  type Locale,
  type MarketingClientDetailDto,
  type MarketingClientLinkDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { errorMessage } from '../../../shared/lib/errors';
import { localized } from '../../../shared/lib/format';
import { Badge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { Dialog } from '../../../shared/ui/Dialog';
import { FormDialog } from '../../../shared/ui/FormDialog';
import { Field } from '../../../shared/ui/form';
import { PlusIcon, TrashIcon } from '../../../shared/ui/icons';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { SearchableSelect } from '../../../shared/ui/SearchableSelect';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useAddClientLink, useRemoveClientLink, useUnlinkedRows } from '../api/clients-queries';
import { UnavailableSources } from './UnavailableSources';

const linkKey = (link: { source: ClientSourceKey; sourceId: string }): string =>
  `${link.source}:${link.sourceId}`;

/** Link the client to a row no client holds, chosen under its list's name. */
const AddLinkDialog = ({
  open,
  onClose,
  client,
}: {
  open: boolean;
  onClose: () => void;
  client: MarketingClientDetailDto;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const waiting = useUnlinkedRows(open);
  const [picked, setPicked] = useState('');
  const [failure, setFailure] = useState<unknown>(null);
  useEffect(() => {
    if (!open) return;
    setPicked('');
    setFailure(null);
  }, [open]);

  // Each list's rows together, under its name.
  const rows = CLIENT_SOURCES.flatMap((source) =>
    (waiting.data?.rows ?? []).filter((row) => row.source === source),
  );
  const row = rows.find((candidate) => linkKey(candidate) === picked);
  const add = useAddClientLink();
  const required = useRequiredFields(
    [{ key: 'row', label: t('marketing.clients.links.row'), ok: row !== undefined }],
    open,
  );
  const save = async (): Promise<void> => {
    if (row === undefined) return;
    setFailure(null);
    try {
      await add.mutateAsync({
        id: client.id,
        body: { source: row.source, sourceId: row.sourceId, version: client.version },
      });
      toast.success(t('marketing.linking.linked'));
      onClose();
    } catch (error) {
      setFailure(error);
    }
  };

  return (
    <FormDialog
      mark="marketing"
      open={open}
      onClose={onClose}
      tall
      title={t('marketing.clients.links.add')}
      description={`${localized(client.name, locale)} — ${client.code}`}
      required={required}
      onSave={save}
      saveLabel={t('marketing.linking.link')}
      busy={add.isPending}
      error={failure === null ? null : errorMessage(failure, locale)}
    >
      <UnavailableSources sources={waiting.data?.unavailable ?? []} />
      {waiting.isError ? (
        <ErrorState error={waiting.error} onRetry={() => void waiting.refetch()} />
      ) : (
        <Field
          label={t('marketing.clients.links.row')}
          hint={t('marketing.clients.links.rowHint')}
          error={
            waiting.data === undefined || rows.length > 0
              ? undefined
              : t(
                  waiting.data.unavailable.length === 0
                    ? 'marketing.linking.empty'
                    : 'marketing.linking.emptyPart',
                )
          }
          required
          missing={required.isMissing('row')}
        >
          <SearchableSelect
            value={picked}
            onChange={setPicked}
            options={rows.map((candidate) => ({
              value: linkKey(candidate),
              label: `${localized(candidate.name, locale)}${
                candidate.isActive ? '' : ` (${t('marketing.status.inactive')})`
              }`,
            }))}
            optionHeading={(value) =>
              t(`marketing.sources.${value.slice(0, value.indexOf(':')) as ClientSourceKey}`)
            }
            loading={waiting.isLoading}
            ariaLabel={t('marketing.clients.links.row')}
          />
        </Field>
      )}
    </FormDialog>
  );
};

/** Unlink a row: it goes back to waiting, and nothing changes in its own list. */
const RemoveLinkDialog = ({
  client,
  link,
  name,
  onClose,
}: {
  client: MarketingClientDetailDto;
  link: MarketingClientLinkDto | null;
  name: string;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const remove = useRemoveClientLink();
  const [failure, setFailure] = useState<unknown>(null);
  useEffect(() => {
    if (link !== null) setFailure(null);
  }, [link]);
  const confirm = async (): Promise<void> => {
    if (link === null) return;
    setFailure(null);
    try {
      await remove.mutateAsync({
        id: client.id,
        source: link.source,
        sourceId: link.sourceId,
        version: client.version,
      });
      toast.success(t('marketing.clients.links.removed'));
      onClose();
    } catch (error) {
      setFailure(error);
    }
  };
  return (
    <Dialog
      open={link !== null}
      onClose={onClose}
      title={t('marketing.clients.links.remove')}
      {...(link === null ? {} : { description: name })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" loading={remove.isPending} onClick={() => void confirm()}>
            {t('common.remove')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {failure !== null && (
          <p
            role="alert"
            className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
          >
            {errorMessage(failure, locale)}
          </p>
        )}
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {t('marketing.clients.links.removeBody')}
        </p>
      </div>
    </Dialog>
  );
};

export const ClientLinks = ({ client }: { client: MarketingClientDetailDto }): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const mayEdit = can('marketingClient.edit');
  const full = client.links.length >= MARKETING_CLIENT_MAX_LINKS;
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<MarketingClientLinkDto | null>(null);

  /** What a link reads as: its row's name, or why there is none. */
  const nameOf = (link: MarketingClientLinkDto): string =>
    link.name === null
      ? t(`marketing.clients.links.state.${link.state}`)
      : localized(link.name, locale);

  return (
    <Card>
      <CardHeader
        title={t('marketing.clients.links.title')}
        {...(mayEdit && !full
          ? {
              actions: (
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<PlusIcon className="h-4 w-4" />}
                  onClick={() => setAdding(true)}
                >
                  {t('marketing.clients.links.add')}
                </Button>
              ),
            }
          : {})}
      />
      <CardBody>
        {mayEdit && full && (
          <p className="mb-3 text-xs text-slate-500 dark:text-slate-400" data-client-links-full="">
            {t('marketing.clients.links.full')}
          </p>
        )}
        {client.links.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {t('marketing.clients.links.none')}
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {client.links.map((link) => {
              const name = nameOf(link);
              const source = t(`marketing.sources.${link.source}`);
              return (
                <li
                  key={linkKey(link)}
                  className="flex items-center gap-3 py-2"
                  data-client-link={link.state}
                >
                  <div className="min-w-0 flex-1">
                    {link.state === 'linked' ? (
                      <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                        {name}
                      </p>
                    ) : (
                      <Badge size="sm" tone={link.state === 'missing' ? 'warning' : 'neutral'}>
                        {name}
                      </Badge>
                    )}
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{source}</p>
                  </div>
                  {link.isActive === false && (
                    <Badge size="sm" tone="neutral">
                      {t('marketing.status.inactive')}
                    </Badge>
                  )}
                  {mayEdit && (
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`${t('marketing.clients.links.remove')} — ${name} (${source})`}
                      title={t('marketing.clients.links.remove')}
                      onClick={() => setRemoving(link)}
                    >
                      <TrashIcon className="h-4 w-4" />
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardBody>
      {mayEdit && (
        <>
          <AddLinkDialog open={adding} onClose={() => setAdding(false)} client={client} />
          <RemoveLinkDialog
            client={client}
            link={removing}
            name={
              removing === null
                ? ''
                : `${nameOf(removing)} — ${t(`marketing.sources.${removing.source}`)}`
            }
            onClose={() => setRemoving(null)}
          />
        </>
      )}
    </Card>
  );
};
