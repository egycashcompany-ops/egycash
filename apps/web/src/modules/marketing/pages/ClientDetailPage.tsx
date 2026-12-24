// One client's record (marketing-module-design §5.1, §10): who it is and its registration numbers, whom
// to ask, its papers, and where it stands in the lists other modules keep. After Administrative
// Affairs' supplier record. Opened from the register; its edit is a dialog here, never a route.
//
// The record is mounted afresh for each `:id`, so a dialog left open across Back or Forward never
// saves over a client other than the one it was opened for.
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { type Locale, type MarketingClientDetailDto } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { StatusBadge } from '../../../shared/ui/Badge';
import { Button } from '../../../shared/ui/Button';
import { Card, CardBody, CardHeader } from '../../../shared/ui/Card';
import { ContactPeopleList } from '../../../shared/ui/ContactPeople';
import { EditIcon } from '../../../shared/ui/icons';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { localized } from '../../../shared/lib/format';
import { useMarketingClient } from '../api/clients-queries';
import { ClientFormDialog } from '../components/ClientFormDialog';
import { ClientLinks } from '../components/ClientLinks';
import { ClientPapers } from '../components/ClientPapers';

/** One label/value row; an empty value is a dash, a code or an English name reads left to right. */
const Fact = ({
  label,
  value,
  mono = false,
  ltr = false,
}: {
  label: string;
  value: string | null;
  mono?: boolean;
  ltr?: boolean;
}): JSX.Element => {
  const empty = value === null || value === '';
  return (
    <div className="py-2">
      <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
      <dd
        className={`mt-0.5 text-sm text-slate-800 dark:text-slate-100 ${mono ? 'font-mono' : ''}`}
      >
        {empty ? '—' : mono || ltr ? <span dir="ltr">{value}</span> : value}
      </dd>
    </div>
  );
};

/** One client's record, mounted for one id: its dialogs never outlive it. */
const ClientRecord = ({ id }: { id: string }): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { data: client, isPending, error, refetch } = useMarketingClient(id);
  // The client as it was when its form opened: a re-read underneath must not reset what is being
  // typed. After a refused save the form reads the client afresh itself.
  const [editing, setEditing] = useState<MarketingClientDetailDto | null>(null);

  if (isPending) {
    return (
      <PageContainer>
        <LoadingState />
      </PageContainer>
    );
  }
  // A re-read that fails later leaves the client on the page, with whatever is being typed on it.
  if (client === undefined) {
    return (
      <PageContainer>
        <ErrorState error={error} onRetry={() => void refetch()} />
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <PageHeader
        title={localized(client.name, locale)}
        breadcrumbs={[
          { label: t('marketing.module.title') },
          { label: t('marketing.nav.clients'), to: '/marketing/clients' },
          { label: client.code },
        ]}
        actions={
          can('marketingClient.edit') ? (
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<EditIcon className="h-4 w-4" />}
              onClick={() => setEditing(client)}
            >
              {t('marketing.clients.edit')}
            </Button>
          ) : undefined
        }
      />

      {/* One column of zero minimum below `lg`: a paper's truncated row never widens the cards past
          a phone's screen (an implicit track would grow to the row's unwrapped length). */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title={t('marketing.clients.sections.identity')} />
          <CardBody>
            <dl className="grid gap-x-6 sm:grid-cols-2">
              <Fact label={t('marketing.clients.fields.code')} value={client.code} mono />
              <div className="py-2">
                <dt className="text-xs text-slate-500 dark:text-slate-400">{t('common.status')}</dt>
                <dd className="mt-0.5">
                  <StatusBadge
                    tone={client.isActive ? 'success' : 'neutral'}
                    label={t(
                      client.isActive ? 'marketing.status.active' : 'marketing.status.inactive',
                    )}
                  />
                </dd>
              </div>
              <Fact label={t('marketing.fields.nameAr')} value={client.name.ar} />
              <Fact label={t('marketing.fields.nameEn')} value={client.name.en} ltr />
              <Fact
                label={t('marketing.clients.fields.kind')}
                value={t(`marketing.kinds.${client.kind}`)}
              />
              <Fact label={t('marketing.clients.fields.address')} value={client.address} />
              <Fact label={t('marketing.clients.fields.taxNumber')} value={client.taxNumber} mono />
              <Fact
                label={t('marketing.clients.fields.commercialRegistry')}
                value={client.commercialRegistry}
                mono
              />
              <div className="sm:col-span-2">
                <Fact label={t('marketing.clients.fields.notes')} value={client.notes} />
              </div>
            </dl>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t('marketing.clients.contacts.title')} />
          <CardBody>
            <ContactPeopleList
              people={client.contacts}
              none="marketing.clients.contacts.none"
              mark="client-contact"
            />
          </CardBody>
        </Card>

        <ClientPapers
          className="lg:col-span-2"
          client={client}
          onScanPending={() => void refetch()}
        />

        <ClientLinks client={client} />
      </div>

      <ClientFormDialog open={editing !== null} onClose={() => setEditing(null)} client={editing} />
    </PageContainer>
  );
};

export const ClientDetailPage = (): JSX.Element => {
  const { id = '' } = useParams<{ id: string }>();
  return <ClientRecord key={id} id={id} />;
};
