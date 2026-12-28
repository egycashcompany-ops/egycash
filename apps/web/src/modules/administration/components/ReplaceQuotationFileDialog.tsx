// The replacement of a quotation's file (P3 plan §4.3, §9.4; P3.W2): the new file takes the place of
// the current one, which stays in Files. Written after a purchase request's «إرفاق ملف»
// (`DocumentAttachments.tsx`), and opened from two places: the record's card of quotations,
// and the quotation's own editor.
//
// THE CALLER HANDS IN THE QUOTATION, and so the version it is replaced at: the card its list's row as
// it now is, the editor the quotation its form stands on — so a replacement never carries a version
// whose changes the reader has not seen. It decides nothing by the status: the server lists
// `replaceFile` while bidding is open, and after its close for a blocked file alone.
//
// The shared picker checks a file's size and nothing else on a drop, so a file of another type is
// refused here before it is sent, and the picker is made fresh. A file the reader has since changed
// answers what was refused of it, and that is said no more.
import { useEffect, useState } from 'react';
import {
  ADMINISTRATION_QUOTATION_FILE_MAX_MB,
  ADMINISTRATION_QUOTATION_FILE_MIMES,
  type AdministrationQuotationDto,
  type Locale,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { localized } from '../../../shared/lib/format';
import { FileUpload } from '../../../shared/ui/FileUpload';
import { Field } from '../../../shared/ui/form';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { useReplaceQuotationFile } from '../api/rfqs-queries';
import { fileMissingKey, isStaleRefusal, quotationRefusalAlert } from '../lib/refusals';
import { AdministrationDialogFrame } from './AdministrationDialogFrame';
import { isolatedLabel } from './PurchaseRequestAttachments';
import { sayRfqOutcome } from './RfqActionDialogs';
import {
  alertOf,
  awaitsReread,
  rereadFailed,
  sayGoneOrDone,
  useClosedWhenActGone,
  useRefusedPress,
} from './act-dialogs';

const P = 'administration.rfqs.quotations';

/** What a quotation's file may be: a phone photo of the paper, or a scanned or saved PDF. */
export const QUOTATION_FILE_ACCEPT = ADMINISTRATION_QUOTATION_FILE_MIMES.join(',');

/** Is this file one the quotations' category takes (by its type, as the server reads it)? */
export const quotationFileAllowed = (file: Pick<File, 'type'>): boolean =>
  (ADMINISTRATION_QUOTATION_FILE_MIMES as readonly string[]).includes(file.type);

/** What a quotation's dialog is told by the card or the editor that opens it. */
export interface QuotationDialogProps {
  open: boolean;
  onClose: () => void;
  /** The quotation, at the version whose changes the reader has seen. */
  quotation: AdministrationQuotationDto;
  /** Its last read failed: a moved version is not said to be on the page. */
  unread: boolean;
  /** It is being read: what the page shows of a moved version is not known yet. */
  rereading: boolean;
}

/**
 * What names a quotation in a toast, which may stand over another RFQ's page: the RFQ, and the supplier. So
 * is an order named that has no number yet, by the award it buys of.
 */
export const quotationNamed = (
  {
    rfqNumber,
    supplier,
  }: {
    rfqNumber: string | null;
    supplier: Pick<AdministrationQuotationDto['supplier'], 'name'>;
  },
  locale: Locale,
): string => {
  const name = isolatedLabel(localized(supplier.name, locale));
  return rfqNumber === null ? name : `${rfqNumber} — ${name}`;
};

/** A refused press: what refused it, and the quotation it was made on. */
export interface RefusedQuotationPress {
  error: unknown;
  quotation: Pick<AdministrationQuotationDto, 'version'>;
}

/**
 * The alert's sentence for a quotation's refused press, or nothing before one. `unread` says that the
 * page still shows what was refused, its re-read having failed (`rereadFailed`). A file that could not
 * be read is said at its box.
 */
export const quotationAlert = (
  failure: RefusedQuotationPress | null,
  unread: boolean,
  locale: Locale,
  t: ReturnType<typeof useT>,
): string | null =>
  alertOf(failure?.error ?? null, t(`${P}.refusals.${unread ? 'staleUnread' : 'stale'}`), (error) =>
    quotationRefusalAlert(error, locale, t, { shown: (place) => place.file === true }),
  );

export const ReplaceQuotationFileDialog = ({
  open,
  onClose,
  quotation,
  unread,
  rereading,
  onReplaced,
  onStale,
}: QuotationDialogProps & {
  /** The quotation as the server answered it, or undefined on a 204. */
  onReplaced?: (answered: AdministrationQuotationDto | undefined) => void;
  /** The version has moved: the editor merges what it holds before anything is said here. */
  onStale?: (error: unknown) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const replace = useReplaceQuotationFile();
  const [file, setFile] = useState<File | null>(null);
  const [wrongType, setWrongType] = useState(false);
  const title = t(`${P}.acts.replaceFile`);
  const supplier = isolatedLabel(localized(quotation.supplier.name, locale));
  const [failure, setFailure, stillThere] = useRefusedPress<RefusedQuotationPress & { file: File }>(
    open,
    { act: title, of: quotationNamed(quotation, locale) },
    ({ error }) => quotationRefusalAlert(error, locale, t, { shown: () => false }),
    () => setFile(file),
  );
  // The picker keeps its own list, and starts it from the file held here each time it is drawn. So the file
  // goes as the dialog closes, never as it opens: a picker made anew then takes away the focus it was given.
  const [picker, setPicker] = useState(0);
  useEffect(() => {
    if (open) return;
    setWrongType(false);
    // A moved version sends the reader to the page and back here: the file they chose waits.
    if (!isStaleRefusal(failure?.error)) setFile(null);
  }, [open]);
  useClosedWhenActGone(
    open,
    failure,
    quotation,
    'replaceFile',
    t(`${P}.refusals.moved`),
    onClose,
    sayGoneOrDone,
  );
  const waits = awaitsReread(failure?.error, failure?.quotation, quotation, rereading);
  // A refusal stands while it speaks of the version, or of the file still chosen.
  const stands = failure !== null && (isStaleRefusal(failure.error) || failure.file === file);
  const refused = stands ? failure : null;
  const missingFile = fileMissingKey(refused?.error);

  const pick = (files: File[]): void => {
    const picked = files[0] ?? null;
    const wrong = picked !== null && !quotationFileAllowed(picked);
    setWrongType(wrong);
    setFile(wrong ? null : picked);
    if (wrong) setPicker((n) => n + 1);
  };
  const required = useRequiredFields(
    [{ key: 'file', label: t(`${P}.replace.file`), ok: file !== null }],
    open,
  );
  const save = async (): Promise<void> => {
    if (file === null) return;
    setFailure(null);
    try {
      const answered = await replace.mutateAsync({
        rfqId: quotation.rfqId,
        quotationId: quotation.id,
        file,
        version: quotation.version,
      });
      sayRfqOutcome(t, t('administration.rfqs.outcomes.quotationFileReplaced'), answered);
      // Opened again meanwhile, the dialog is for another file.
      if (stillThere()) onClose();
      onReplaced?.(answered);
    } catch (error) {
      setFailure({ error, quotation, file });
      if (isStaleRefusal(error)) onStale?.(error);
    }
  };

  return (
    <AdministrationDialogFrame
      open={open}
      onClose={onClose}
      title={title}
      description={supplier}
      required={required}
      onSave={save}
      busy={replace.isPending || waits}
      error={
        waits
          ? null
          : quotationAlert(refused, rereadFailed(unread, failure?.quotation, quotation), locale, t)
      }
    >
      <p className="text-sm text-slate-600 dark:text-slate-300">{t(`${P}.replace.body`)}</p>
      <Field
        label={t(`${P}.replace.file`)}
        hint={t('administration.purchaseRequests.attachments.fileHint')}
        required
        missing={required.isMissing('file')}
        error={
          wrongType
            ? t('administration.suppliers.papers.wrongType')
            : missingFile === undefined
              ? undefined
              : t(missingFile)
        }
      >
        <FileUpload
          key={picker}
          accept={QUOTATION_FILE_ACCEPT}
          maxSizeMb={ADMINISTRATION_QUOTATION_FILE_MAX_MB}
          initialFiles={file === null ? [] : [file]}
          onFiles={pick}
          disabled={replace.isPending}
        />
      </Field>
    </AdministrationDialogFrame>
  );
};
