// Create or edit a customer login.
//
// The one thing worth noticing is what is NOT here: a password. Staff never choose or see one.
// Creating an account returns a one-time setup link, which this shows once for hand-over — after
// that it is unrecoverable and a new one has to be issued, which is the point of it.
//
// Otherwise the form is gold's own modal (PortalUsers.jsx:66-83): titled «مستخدم بوابة جديد» /
// «تعديل مستخدم بوابة», a two-column grid at the large size, the fields in its order — name,
// username, phone, «الجهة (شركة / صندوق)» with «اختر الجهة…», and «الحالة» — and «تم حفظ المستخدم»
// once it saved.
import { useState, type FormEvent } from 'react';
import { type GoldPortalAccountDto, type UpdateGoldPortalAccount } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { Dialog } from '../../../shared/ui/Dialog';
import { Button } from '../../../shared/ui/Button';
import { Field, Input, Select } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import {
  useChangeGoldPortalAccountStatus,
  useCreateGoldPortalAccount,
  useUpdateGoldPortalAccount,
} from '../api/gold-queries';
import { useGoldCompanyOptions } from '../components/useGoldCompanyOptions';

/** Gold's two states, as its «الحالة» select offered them (PortalUsers.jsx:77). */
export type PortalAccountFormStatus = 'active' | 'suspended';

/**
 * What the «الحالة» select starts on. Gold had a boolean; the platform has four states. Only a
 * suspended login reads «موقوف» — an invited one has not been stopped by anyone, it is waiting for
 * the customer, so it sits on «نشط» («not stopped») and leaving it there changes nothing.
 */
export const portalAccountFormStatus = (status: string): PortalAccountFormStatus =>
  status === 'suspended' ? 'suspended' : 'active';

/**
 * The status change a save has to make, if any. Only a real move between the two answers is
 * sent: re-saving an invited login on «نشط» must not try invited → active, which the platform
 * refuses (an account becomes active by its owner using the setup link, never by staff).
 */
export const portalAccountStatusChange = (
  account: Pick<GoldPortalAccountDto, 'status'>,
  chosen: PortalAccountFormStatus,
): PortalAccountFormStatus | null =>
  portalAccountFormStatus(account.status) === chosen ? null : chosen;

/**
 * The Arabic first and last name the edit form starts on. The list only carries `fullName`, which
 * the API builds as `first.ar + ' ' + last.ar`, so it is split at its first space. A first name
 * that itself has a space («عبد الله») splits one word late — harmless, because an untouched name
 * is never sent back (see portalAccountNameChange), and a corrected one is re-joined the same way.
 */
export const splitPortalAccountName = (fullName: string): { first: string; last: string } => {
  const trimmed = fullName.trim();
  const at = trimmed.indexOf(' ');
  return at === -1
    ? { first: trimmed, last: '' }
    : { first: trimmed.slice(0, at), last: trimmed.slice(at + 1).trim() };
};

export interface PortalAccountNameFields {
  firstNameAr: string;
  lastNameAr: string;
  firstNameEn: string;
  lastNameEn: string;
}

/**
 * The name part of an edit, if the name was touched. Gold's «الاسم» was editable on an existing
 * login (PortalUsers.jsx:69), so a misspelt name could be corrected. The English names are not
 * on the list, so their fields start blank: left blank they fall back to the Arabic, as create
 * does. Nothing is sent when the name was left as it was, so the stored English (which this form
 * never saw) is only replaced when someone actually corrects the name.
 */
export const portalAccountNameChange = (
  fullName: string,
  fields: PortalAccountNameFields,
): Pick<UpdateGoldPortalAccount, 'firstName' | 'lastName'> => {
  const before = splitPortalAccountName(fullName);
  const firstAr = fields.firstNameAr.trim();
  const lastAr = fields.lastNameAr.trim();
  const firstEn = fields.firstNameEn.trim();
  const lastEn = fields.lastNameEn.trim();
  const touched =
    firstAr !== before.first || lastAr !== before.last || firstEn !== '' || lastEn !== '';
  if (!touched) return {};
  // Both halves go together: the split above is a guess, so re-sending only one half could
  // duplicate or drop a word of the other.
  return {
    firstName: { ar: firstAr, en: firstEn || firstAr },
    lastName: { ar: lastAr, en: lastEn || lastAr },
  };
};

/**
 * An edit is two calls — the profile, then the platform's own status move — each needing the
 * account's current version. The version the first call returns is handed to `remember` before
 * the second runs, so if the status move fails the dialog's next «حفظ» starts from it instead of
 * the row's stale snapshot (which would only ever earn a version conflict).
 */
export const savePortalAccountEdit = async (steps: {
  version: number;
  update: (version: number) => Promise<{ version: number }>;
  changeStatus: ((version: number) => Promise<unknown>) | null;
  remember: (version: number) => void;
}): Promise<void> => {
  const saved = await steps.update(steps.version);
  steps.remember(saved.version);
  if (steps.changeStatus !== null) await steps.changeStatus(saved.version);
};

export const PortalAccountDialog = ({
  account,
  onClose,
}: {
  account: GoldPortalAccountDto | null;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const companies = useGoldCompanyOptions();
  const create = useCreateGoldPortalAccount();
  const update = useUpdateGoldPortalAccount();
  const changeStatus = useChangeGoldPortalAccountStatus();

  const startName = splitPortalAccountName(account?.fullName ?? '');
  const [companyId, setCompanyId] = useState(account?.companyId ?? '');
  const [firstNameAr, setFirstNameAr] = useState(startName.first);
  const [lastNameAr, setLastNameAr] = useState(startName.last);
  const [firstNameEn, setFirstNameEn] = useState('');
  const [lastNameEn, setLastNameEn] = useState('');
  const [username, setUsername] = useState(account?.username ?? '');
  const [email, setEmail] = useState(account?.email ?? '');
  const [phone, setPhone] = useState(account?.phone ?? '');
  const [status, setStatus] = useState<PortalAccountFormStatus>(
    portalAccountFormStatus(account?.status ?? 'active'),
  );
  const [setupLink, setSetupLink] = useState<string | null>(null);
  // The account's version as this dialog last left it — see savePortalAccountEdit.
  const [version, setVersion] = useState(account?.version ?? 0);

  const editing = account !== null;
  const nameChange =
    account === null
      ? {}
      : portalAccountNameChange(account.fullName, {
          firstNameAr,
          lastNameAr,
          firstNameEn,
          lastNameEn,
        });

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    try {
      if (editing) {
        // Gold saved «الحالة» with the rest of the form. Here it is the platform's own status
        // move, so it goes second, on the version the profile save just produced.
        const move = portalAccountStatusChange(account, status);
        await savePortalAccountEdit({
          version,
          update: (v) =>
            update.mutateAsync({
              id: account.id,
              body: {
                companyId,
                ...nameChange,
                email: email.trim() === '' ? null : email.trim(),
                phone: phone.trim() === '' ? null : phone.trim(),
                version: v,
              },
            }),
          changeStatus:
            move === null
              ? null
              : (v) =>
                  changeStatus.mutateAsync({ id: account.id, body: { status: move, version: v } }),
          remember: setVersion,
        });
        toast.success(t('gold.portalAccounts.saved'));
        onClose();
        return;
      }
      const created = await create.mutateAsync({
        companyId,
        firstName: { ar: firstNameAr.trim(), en: firstNameEn.trim() || firstNameAr.trim() },
        lastName: { ar: lastNameAr.trim(), en: lastNameEn.trim() || lastNameAr.trim() },
        username: username.trim(),
        ...(email.trim() === '' ? {} : { email: email.trim() }),
        ...(phone.trim() === '' ? {} : { phone: phone.trim() }),
      });
      toast.success(t('gold.portalAccounts.saved'));
      setSetupLink(created.activationToken);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    }
  };

  if (setupLink !== null) {
    return (
      <Dialog
        open
        onClose={onClose}
        title={t('gold.portalAccounts.created')}
        footer={<Button onClick={onClose}>{t('gold.common.cancel')}</Button>}
      >
        <div className="space-y-3">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {t('gold.portalAccounts.setupLinkHint')}
          </p>
          <code className="block break-all rounded-lg bg-slate-100 p-3 text-xs dark:bg-slate-800">
            {setupLink}
          </code>
        </div>
      </Dialog>
    );
  }

  const arabicName = firstNameAr.trim() !== '' && lastNameAr.trim() !== '';
  // On edit the Arabic name is only demanded once it is being changed: a login whose stored name
  // does not split in two must still be savable for its phone or status.
  const complete =
    companyId !== '' &&
    (editing ? !('firstName' in nameChange) || arabicName : username.trim() !== '' && arabicName);

  const companyField = (
    <Field label={t('gold.portalAccounts.companyField')} required>
      <Select value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
        <option value="">{t('gold.portalAccounts.pickCompany')}</option>
        {companies.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    </Field>
  );
  const phoneField = (
    <Field label={t('gold.portalAccounts.phone')}>
      <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
    </Field>
  );
  const emailField = (
    <Field label={t('gold.portalAccounts.email')}>
      <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
    </Field>
  );

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={editing ? t('gold.portalAccounts.editTitle') : t('gold.portalAccounts.newTitle')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('gold.common.cancel')}
          </Button>
          <Button
            disabled={!complete}
            onClick={(event) => {
              void submit(event);
            }}
          >
            {t('gold.common.save')}
          </Button>
        </>
      }
    >
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(event) => void submit(event)}>
        {/* The name is typed on create and on edit alike, as gold's «الاسم» was
            (PortalUsers.jsx:69) — the gold API rewrites it (UpdateGoldPortalAccountSchema). */}
        <Field label={t('gold.portalAccounts.firstNameAr')} required>
          <Input value={firstNameAr} onChange={(e) => setFirstNameAr(e.target.value)} />
        </Field>
        <Field label={t('gold.portalAccounts.lastNameAr')} required>
          <Input value={lastNameAr} onChange={(e) => setLastNameAr(e.target.value)} />
        </Field>
        <Field label={t('gold.portalAccounts.firstNameEn')}>
          <Input value={firstNameEn} onChange={(e) => setFirstNameEn(e.target.value)} />
        </Field>
        <Field label={t('gold.portalAccounts.lastNameEn')}>
          <Input value={lastNameEn} onChange={(e) => setLastNameEn(e.target.value)} />
        </Field>
        {/* The username is shown, not typed, on an existing login: it is the sign-in identity,
            which the update API does not accept (UpdateGoldPortalAccountSchema has no username). */}
        {editing ? (
          <Field label={t('gold.portalAccounts.username')}>
            <Input value={account.username ?? '—'} disabled readOnly />
          </Field>
        ) : (
          <Field label={t('gold.portalAccounts.username')} required>
            <Input value={username} onChange={(e) => setUsername(e.target.value)} />
          </Field>
        )}

        {phoneField}
        {emailField}
        {companyField}

        {/* «الحالة» on an existing login, as gold's form had it. A new one is not offered it:
            gold could create a login already «موقوف», but here suspending also kills the setup
            link this dialog is about to hand over, so a stopped-at-birth login is useless. */}
        {editing && (
          <Field label={t('gold.common.status')}>
            <Select
              value={status}
              onChange={(e) => setStatus(e.target.value as PortalAccountFormStatus)}
            >
              <option value="active">{t('gold.activeStatus.active')}</option>
              <option value="suspended">{t('gold.portalAccounts.statusSuspended')}</option>
            </Select>
          </Field>
        )}
      </form>
    </Dialog>
  );
};
