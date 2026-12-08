// «إعدادات الكارنيه» — the signature printed on every company ID card, and the signer under it.
//
// The owner's choice («التوقيع يتحفظ محمي»): the card's artwork ships unsigned, and the signature is a
// private picture HR uploads here. It is fetched only by a session holding the card's print grant,
// and drawn onto the card only there; until one is uploaded, cards print unsigned. The signer's
// name and title under it are kept here too, not in the code.
//
// Opened from the card itself. Whoever may print a card sees what will be printed; changing it
// takes the print grant company-wide — the server says so in `canEdit` and refuses otherwise.
import { useEffect, useState } from 'react';
import {
  ID_CARD_SIGNER_NAME_MAX,
  ID_CARD_SIGNER_TITLE_MAX,
  type IdCardSettingsDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { Button } from '../../../../../shared/ui/Button';
import { Dialog } from '../../../../../shared/ui/Dialog';
import { Field, Input } from '../../../../../shared/ui/form';
import { PhotoPickButton } from '../../../../../shared/ui/PhotoPick';
import { TrashIcon, UploadIcon } from '../../../../../shared/ui/icons';
import { toast } from '../../../../../shared/ui/toast/toast-store';
import { ApiError } from '../../../../../shared/lib/api-client';
import { errorMessage } from '../../../../../shared/lib/errors';
import {
  ID_CARD_SIGNATURE_ACCEPT,
  ID_CARD_SIGNATURE_MAX_MB,
  signatureFileProblem,
  useRemoveIdCardSignature,
  useSaveIdCardSettings,
  useSetIdCardSignature,
} from './id-card-settings-api';

export const IdCardSettingsDialog = ({
  open,
  onClose,
  settings,
  signatureUrl,
}: {
  open: boolean;
  onClose: () => void;
  settings: IdCardSettingsDto;
  /** The current signature's object URL, or null with none on file (or while it loads). */
  signatureUrl: string | null;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const save = useSaveIdCardSettings();
  const setSignature = useSetIdCardSignature();
  const remove = useRemoveIdCardSignature();
  const [name, setName] = useState(settings.signerName);
  const [title, setTitle] = useState(settings.signerTitle);
  const [localError, setLocalError] = useState<string | null>(null);
  // «حذف التوقيع؟» asked before the signature is removed.
  const [askRemove, setAskRemove] = useState(false);
  const canEdit = settings.canEdit;

  // Opened again, the boxes start from what is saved, not from what was typed and abandoned.
  useEffect(() => {
    if (!open) return;
    setName(settings.signerName);
    setTitle(settings.signerTitle);
  }, [open, settings.signerName, settings.signerTitle]);

  const resetAll = (): void => {
    setLocalError(null);
    setAskRemove(false);
    save.reset();
    setSignature.reset();
    remove.reset();
  };

  const close = (): void => {
    resetAll();
    onClose();
  };

  /** A picture checked against the server's own rules first, then uploaded at once. */
  const pick = (file: File): void => {
    resetAll();
    const problem = signatureFileProblem(file);
    if (problem !== null) {
      setLocalError(t(`employees.idCard.settings.${problem}`, { mb: ID_CARD_SIGNATURE_MAX_MB }));
      return;
    }
    setSignature.mutate(file, {
      onSuccess: () => toast.success(t('employees.idCard.settings.uploaded')),
    });
  };

  const failure = setSignature.error ?? remove.error ?? save.error;
  // The server's two picture rules said by their own words; anything else as the app says errors.
  const detail = failure instanceof ApiError ? failure.details?.[0]?.code : undefined;
  const message =
    localError ??
    (failure === null
      ? null
      : detail === 'UNSUPPORTED_MEDIA_TYPE'
        ? t('employees.idCard.settings.notAnImage')
        : detail === 'TOO_LARGE'
          ? t('employees.idCard.settings.tooLarge', { mb: ID_CARD_SIGNATURE_MAX_MB })
          : errorMessage(failure, locale));
  const busy = save.isPending || setSignature.isPending || remove.isPending;
  const changed = name.trim() !== settings.signerName || title.trim() !== settings.signerTitle;
  const pickLabel = t(
    settings.hasSignature
      ? 'employees.idCard.settings.replace'
      : 'employees.idCard.settings.upload',
  );

  const saveSigner = (): void => {
    resetAll();
    save.mutate(
      {
        signerName: name.trim(),
        signerTitle: title.trim(),
        ...(settings.version === null ? {} : { version: settings.version }),
      },
      { onSuccess: () => toast.success(t('employees.idCard.settings.saved')) },
    );
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title={t('employees.idCard.settings.title')}
      size="md"
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={busy}>
            {t('common.close')}
          </Button>
          {canEdit && (
            <Button
              disabled={!changed || setSignature.isPending || remove.isPending}
              loading={save.isPending}
              onClick={saveSigner}
            >
              {t('common.save')}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-5 py-1">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {t('employees.idCard.settings.hint')}
        </p>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            {t('employees.idCard.settings.signature')}
          </h3>
          <div
            data-id-card-signature={signatureUrl === null ? 'none' : 'shown'}
            className="flex h-28 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white px-3 dark:border-slate-600"
          >
            {signatureUrl === null ? (
              <p className="text-center text-xs text-slate-500">
                {t('employees.idCard.settings.noSignature')}
              </p>
            ) : (
              <img
                src={signatureUrl}
                alt={t('employees.idCard.settings.current')}
                className="max-h-24 max-w-full select-none object-contain"
                draggable={false}
              />
            )}
          </div>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <PhotoPickButton
                accept={ID_CARD_SIGNATURE_ACCEPT}
                camera={false}
                onFile={pick}
                disabled={busy}
                label={pickLabel}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <UploadIcon className="h-4 w-4" />
                {pickLabel}
              </PhotoPickButton>
              {settings.hasSignature && !askRemove && (
                <Button
                  size="sm"
                  variant="ghost-danger"
                  leftIcon={<TrashIcon className="h-4 w-4" />}
                  disabled={busy}
                  onClick={() => setAskRemove(true)}
                >
                  {t('employees.idCard.settings.remove')}
                </Button>
              )}
              {setSignature.isPending && (
                <span role="status" className="text-xs text-brand-700 dark:text-brand-300">
                  {t('employees.idCard.settings.uploading')}
                </span>
              )}
            </div>
          )}
          {askRemove && settings.hasSignature && (
            <div
              role="alertdialog"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
            >
              <span>{t('employees.idCard.settings.removeQuestion')}</span>
              <span className="flex gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setAskRemove(false)}
                  disabled={remove.isPending}
                >
                  {t('common.cancel')}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  loading={remove.isPending}
                  onClick={() =>
                    remove.mutate(undefined, {
                      onSuccess: () => {
                        setAskRemove(false);
                        toast.success(t('employees.idCard.settings.removed'));
                      },
                    })
                  }
                >
                  {t('employees.idCard.settings.remove')}
                </Button>
              </span>
            </div>
          )}
          {canEdit && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('employees.idCard.settings.uploadHint', { mb: ID_CARD_SIGNATURE_MAX_MB })}
            </p>
          )}
        </section>

        <section className="space-y-3">
          <Field label={t('employees.idCard.settings.signerName')} htmlFor="id-card-signer-name">
            <Input
              id="id-card-signer-name"
              value={name}
              maxLength={ID_CARD_SIGNER_NAME_MAX}
              disabled={!canEdit || busy}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Field
            label={t('employees.idCard.settings.signerTitle')}
            htmlFor="id-card-signer-title"
            hint={t('employees.idCard.settings.signerHint')}
          >
            <Input
              id="id-card-signer-title"
              value={title}
              maxLength={ID_CARD_SIGNER_TITLE_MAX}
              disabled={!canEdit || busy}
              onChange={(event) => setTitle(event.target.value)}
            />
          </Field>
        </section>

        {!canEdit && (
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
            {t('employees.idCard.settings.readOnly')}
          </p>
        )}

        {message !== null && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {message}
          </p>
        )}
      </div>
    </Dialog>
  );
};
