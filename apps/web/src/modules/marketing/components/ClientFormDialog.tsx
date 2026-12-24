// The client's form (marketing-module-design §5.1): add a client to the register, make one from a row
// waiting to be linked, or correct one on its own page — a dialog, never a route, after Administrative
// Affairs' supplier form.
//
// No code field: the server takes «CL-00001» inside the create. No papers and no links: they are kept
// on the client's page. A client made from a waiting row carries that row's link in the same save, so
// there is never a client without the link it was made for.
//
// A save refused for a moved version overwrites nothing: the form reads the client afresh, lays the
// reader's own changes over it (`carryEdits`) and says so.
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  CLIENT_KINDS,
  MARKETING_CLIENT_MAX_CONTACTS,
  type ClientKind,
  type Locale,
  type MarketingClientDetailDto,
  type MarketingUnlinkedRowDto,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { errorMessage } from '../../../shared/lib/errors';
import { carryEdits } from '../../../shared/lib/form-edits';
import { formatNumber, localized } from '../../../shared/lib/format';
import { ContactPeopleFields, type ContactWords } from '../../../shared/ui/ContactPeople';
import { FormDialog } from '../../../shared/ui/FormDialog';
import { Checkbox, Field, Input, Select, Textarea } from '../../../shared/ui/form';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { getClient } from '../api/clients-api';
import { useCreateClient, useUpdateClient } from '../api/clients-queries';
import { clientKey } from '../api/marketing-keys';
import {
  ADDRESS_MAX,
  NOTES_MAX,
  REGISTRY_NUMBER_MAX,
  clientChanges,
  clientCreateBody,
  clientFormFrom,
  clientFormFromRow,
  clientRequired,
  contactEmailProblems,
  type ClientForm,
} from '../lib/client-form';
import { NAME_MAX } from '../lib/list-form';
import { isStale, nameTaken } from '../lib/refusals';

const CONTACT_WORDS: ContactWords = {
  title: 'marketing.clients.contacts.title',
  add: 'marketing.clients.contacts.add',
  none: 'marketing.clients.contacts.none',
  name: 'marketing.clients.contacts.name',
  role: 'marketing.clients.contacts.role',
  phone: 'marketing.clients.contacts.phone',
  email: 'marketing.clients.contacts.email',
  remove: 'marketing.clients.contacts.remove',
};

export const ClientFormDialog = ({
  open,
  onClose,
  client,
  row = null,
}: {
  open: boolean;
  onClose: () => void;
  /** null → a new client. */
  client: MarketingClientDetailDto | null;
  /** The waiting row a new client is made from, and linked to. */
  row?: MarketingUnlinkedRowDto | null;
}): JSX.Element => {
  const t = useT();
  const qc = useQueryClient();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const opened = (): ClientForm => (row === null ? clientFormFrom(client) : clientFormFromRow(row));
  // The client the form was read from: the one opened, or — after a refused save — as it now is.
  const [base, setBase] = useState(client);
  const [form, setForm] = useState<ClientForm>(opened);
  const [failure, setFailure] = useState<unknown>(null);
  const [reread, setReread] = useState(false);
  const [tried, setTried] = useState(false);
  useEffect(() => {
    if (!open) return;
    setBase(client);
    setForm(opened());
    setFailure(null);
    setReread(false);
    setTried(false);
  }, [open, client, row]);
  const set = <K extends keyof ClientForm>(key: K, value: ClientForm[K]): void =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const create = useCreateClient();
  const update = useUpdateClient();
  const filled = clientRequired(form);
  const required = useRequiredFields(
    [
      { key: 'nameAr', label: t('marketing.fields.nameAr'), ok: filled.nameAr },
      { key: 'nameEn', label: t('marketing.fields.nameEn'), ok: filled.nameEn },
      { key: 'kind', label: t('marketing.clients.fields.kind'), ok: filled.kind },
      ...filled.contacts.map((ok, i) => ({
        key: `contact-${String(i)}`,
        label: t('marketing.clients.contacts.nameOf', { n: formatNumber(i + 1, locale) }),
        ok,
      })),
    ],
    open,
  );
  // A box holding no e-mail address is marked once Save is pressed, as the server would refuse it.
  const emails = contactEmailProblems(form);

  const save = async (): Promise<void> => {
    setTried(true);
    const { kind } = form;
    if (kind === '' || emails.includes(true)) return;
    setFailure(null);
    setReread(false);
    try {
      if (base === null) await create.mutateAsync(clientCreateBody({ ...form, kind }, row));
      else {
        await update.mutateAsync({
          id: base.id,
          body: { ...clientChanges(form, base), version: base.version },
        });
      }
      toast.success(t(base === null ? 'marketing.clients.created' : 'marketing.clients.updated'));
      onClose();
    } catch (error) {
      setFailure(error);
      if (base === null || !isStale(error)) return;
      const fresh = await qc
        .fetchQuery({
          queryKey: clientKey(base.id),
          queryFn: () => getClient(base.id),
          staleTime: 0,
        })
        .catch(() => null);
      if (fresh === null) return;
      setBase(fresh);
      setForm(carryEdits(clientFormFrom(base), form, clientFormFrom(fresh)));
      setReread(true);
    }
  };

  const about =
    base !== null
      ? `${localized(base.name, locale)} — ${base.code}`
      : row !== null
        ? t('marketing.linking.fromRow', {
            name: localized(row.name, locale),
            source: t(`marketing.sources.${row.source}`),
          })
        : null;

  return (
    <FormDialog
      mark="marketing"
      open={open}
      onClose={onClose}
      size="lg"
      title={t(base === null ? 'marketing.clients.create' : 'marketing.clients.edit')}
      {...(about === null ? {} : { description: about })}
      required={required}
      onSave={save}
      busy={create.isPending || update.isPending}
      error={
        failure === null
          ? null
          : reread
            ? t('marketing.errors.stale')
            : errorMessage(failure, locale)
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          label={t('marketing.fields.nameAr')}
          required
          missing={required.isMissing('nameAr')}
          error={nameTaken(failure) ? t('marketing.errors.nameTaken') : undefined}
        >
          <Input
            dir="rtl"
            value={form.nameAr}
            maxLength={NAME_MAX}
            onChange={(e) => set('nameAr', e.target.value)}
          />
        </Field>
        <Field label={t('marketing.fields.nameEn')} required missing={required.isMissing('nameEn')}>
          <Input
            dir="ltr"
            value={form.nameEn}
            maxLength={NAME_MAX}
            onChange={(e) => set('nameEn', e.target.value)}
          />
        </Field>
        <Field
          label={t('marketing.clients.fields.kind')}
          required
          missing={required.isMissing('kind')}
          className="sm:col-span-2"
        >
          <Select
            value={form.kind}
            onChange={(e) => set('kind', e.target.value as ClientKind | '')}
          >
            <option value="">{t('common.select')}</option>
            {CLIENT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {t(`marketing.kinds.${kind}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('marketing.clients.fields.address')} className="sm:col-span-2">
          <Input
            value={form.address}
            maxLength={ADDRESS_MAX}
            onChange={(e) => set('address', e.target.value)}
          />
        </Field>
        <Field label={t('marketing.clients.fields.taxNumber')}>
          <Input
            dir="ltr"
            value={form.taxNumber}
            maxLength={REGISTRY_NUMBER_MAX}
            onChange={(e) => set('taxNumber', e.target.value)}
          />
        </Field>
        <Field label={t('marketing.clients.fields.commercialRegistry')}>
          <Input
            dir="ltr"
            value={form.commercialRegistry}
            maxLength={REGISTRY_NUMBER_MAX}
            onChange={(e) => set('commercialRegistry', e.target.value)}
          />
        </Field>
        <Field className="sm:col-span-2" label={t('marketing.clients.fields.notes')}>
          <Textarea
            rows={2}
            value={form.notes}
            maxLength={NOTES_MAX}
            onChange={(e) => set('notes', e.target.value)}
          />
        </Field>
        {base !== null && (
          <div className="sm:col-span-2">
            <Checkbox
              label={t('marketing.clients.fields.isActive')}
              checked={form.isActive}
              onChange={(e) => set('isActive', e.target.checked)}
            />
          </div>
        )}
      </div>

      <ContactPeopleFields
        rows={form.contacts}
        onChange={(contacts) => set('contacts', contacts)}
        max={MARKETING_CLIENT_MAX_CONTACTS}
        words={CONTACT_WORDS}
        mark="client-contact"
        nameMissing={(index) => required.isMissing(`contact-${String(index)}`)}
        emailRefusal={(index) =>
          tried && emails[index] === true ? t('marketing.errors.email') : undefined
        }
      />
    </FormDialog>
  );
};
