// «إضافة شخص للكشف» — put somebody on ONE security-check list by hand.
//
// The person is not an applicant and never becomes one: the entry lives on this batch only, prints
// on its PDF after the applicants, and is followed by the front of their card. Everything the sheet
// asks for is asked here (name, job, national ID, address, mother's name), and under it the card
// front is uploaded or photographed with the same picker and live camera the applicant screens use.
import { useState } from 'react';
import { citiesOfGovernorate, EGYPT_GOVERNORATES, isQuadrupleName, parseNationalId } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { Dialog } from '../../../../../shared/ui/Dialog';
import { Button } from '../../../../../shared/ui/Button';
import { Field, Input } from '../../../../../shared/ui/form';
import { Combobox } from '../../../../../shared/ui/Combobox';
import { toast } from '../../../../../shared/ui/toast/toast-store';
import { CardPhotoPicker } from '../../../../../shared/national-id/CardPhotoPicker';
import { CardCamera } from '../../../../../shared/national-id/CardCamera';
import { useAddBatchManualEntry } from '../api/evaluation-batch-queries';

const GOVERNORATES = EGYPT_GOVERNORATES.map((g) => g.ar);
const withTyped = (options: readonly string[], value: string): string[] =>
  value.trim() === '' || options.includes(value) ? [...options] : [value, ...options];
/** Arabic-Indic and Persian digits typed on an Arabic keyboard, folded to 0-9. */
const toAscii = (v: string): string =>
  v.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

const EMPTY = { name: '', position: '', nationalId: '', line1: '', city: '', governorate: '', motherName: '' };

export const ManualEntryDialog = ({
  batchId,
  version,
  open,
  onClose,
  rebuilds,
}: {
  batchId: string;
  version: number;
  open: boolean;
  onClose: () => void;
  /** The batch is issued: saving rebuilds the PDF. */
  rebuilds: boolean;
}): JSX.Element => {
  const t = useT();
  const add = useAddBatchManualEntry(batchId);
  const [form, setForm] = useState(EMPTY);
  const [card, setCard] = useState<File | null>(null);
  const [camera, setCamera] = useState(false);
  const [touched, setTouched] = useState(false);

  const set = (key: keyof typeof EMPTY) => (value: string) => setForm((f) => ({ ...f, [key]: value }));
  const nid = toAscii(form.nationalId).replace(/\s/g, '');
  const nidOk = parseNationalId(nid) !== null;
  const address = [form.line1, form.city, form.governorate].map((p) => p.trim()).filter(Boolean).join('، ');
  const ready =
    form.name.trim().length >= 2 &&
    nidOk &&
    form.line1.trim() !== '' &&
    form.governorate.trim() !== '' &&
    form.motherName.trim().length >= 2 &&
    card !== null;

  const close = (): void => {
    setForm(EMPTY);
    setCard(null);
    setTouched(false);
    onClose();
  };

  const submit = async (): Promise<void> => {
    setTouched(true);
    if (!ready) return;
    try {
      await add.mutateAsync({
        input: { name: form.name, position: form.position, nationalId: nid, address, motherName: form.motherName },
        card,
        version,
      });
      toast.success(t(rebuilds ? 'batches.manual.addedRebuilding' : 'batches.manual.added'));
      close();
    } catch {
      // surfaced globally
    }
  };

  const err = (bad: boolean): string | undefined => (touched && bad ? t('batches.manual.required') : undefined);

  return (
    <>
      <Dialog
        open={open && !camera}
        onClose={close}
        size="lg"
        title={t('batches.manual.title')}
        description={t('batches.manual.hint')}
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              {t('common.cancel')}
            </Button>
            <Button loading={add.isPending} disabled={touched && !ready} onClick={() => void submit()}>
              {t('batches.manual.confirm')}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label={t('batches.manual.name')}
              required
              error={err(form.name.trim().length < 2)}
              hint={
                form.name.trim() !== '' && !isQuadrupleName(form.name) ? t('batches.manual.quadruple') : undefined
              }
            >
              <Input value={form.name} maxLength={200} autoFocus onChange={(e) => set('name')(e.target.value)} />
            </Field>
            <Field label={t('batches.columns.position')}>
              <Input value={form.position} maxLength={200} onChange={(e) => set('position')(e.target.value)} />
            </Field>
            <Field
              label={t('batches.columns.nationalId')}
              required
              error={
                (touched || nid.length >= 14) && !nidOk ? t('batches.manual.badNationalId', { n: 14 }) : undefined
              }
            >
              <Input
                value={form.nationalId}
                dir="ltr"
                inputMode="numeric"
                maxLength={20}
                className="font-mono tracking-wider"
                onChange={(e) => set('nationalId')(e.target.value)}
              />
            </Field>
            <Field label={t('batches.columns.motherName')} required error={err(form.motherName.trim().length < 2)}>
              <Input value={form.motherName} maxLength={200} onChange={(e) => set('motherName')(e.target.value)} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('batches.incomplete.governorate')} required error={err(form.governorate.trim() === '')}>
              <Combobox
                id="manual-entry-governorate"
                value={form.governorate}
                options={withTyped(GOVERNORATES, form.governorate)}
                onChange={(g) => setForm((f) => (g === f.governorate ? f : { ...f, governorate: g, city: '' }))}
                onCreate={(typed) => setForm((f) => ({ ...f, governorate: typed.trim(), city: '' }))}
                createLabel={(typed) => t('batches.incomplete.addPlace', { name: typed })}
                placeholder={t('applicants.form.selectGovernorate')}
                emptyText={t('common.noResults')}
                clearLabel={t('common.clear')}
              />
            </Field>
            <Field label={t('batches.incomplete.city')}>
              <Combobox
                id="manual-entry-city"
                value={form.city}
                options={withTyped(citiesOfGovernorate(form.governorate), form.city)}
                onChange={set('city')}
                onCreate={(typed) => set('city')(typed.trim())}
                createLabel={(typed) => t('batches.incomplete.addPlace', { name: typed })}
                disabled={form.governorate === ''}
                placeholder={t('applicants.form.selectCity')}
                emptyText={t('common.noResults')}
                clearLabel={t('common.clear')}
              />
            </Field>
          </div>
          <Field label={t('batches.incomplete.line1')} required error={err(form.line1.trim() === '')}>
            <Input value={form.line1} maxLength={400} onChange={(e) => set('line1')(e.target.value)} />
          </Field>

          <div className="pt-1">
            <CardPhotoPicker
              step={1}
              label={t('batches.manual.cardFront')}
              file={card}
              onChange={setCard}
              disabled={add.isPending}
              onCamera={() => setCamera(true)}
            />
            {touched && card === null && (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">{t('batches.manual.cardRequired')}</p>
            )}
          </div>
        </div>
      </Dialog>

      <CardCamera
        side={camera ? 'front' : null}
        continueToBack={false}
        onPhoto={(_side, photo) => {
          setCard(photo);
          setCamera(false);
        }}
        onClose={() => setCamera(false)}
      />
    </>
  );
};
