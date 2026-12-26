// The signed copy of a printed gold paper (the owner, 2026-12-13): print it, have it signed, then
// photograph or scan it and file it here beside the record it belongs to.
//
// One control serves every paper: until a copy is filed it is the upload button; afterwards it is
// the stamp «موقّع», which opens the copy. The bytes are guarded, so they are fetched with the
// session and shown from memory rather than from a link.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  GOLD_SIGNED_PAPER_MIME_TYPES,
  type GoldSignedPaperDto,
  type GoldSignedPaperKind,
} from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { useAppSelector } from '../../../store';
import { Button } from '../../../shared/ui/Button';
import { Dialog } from '../../../shared/ui/Dialog';
import { TrashIcon, UploadIcon } from '../../../shared/ui/icons';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { toast } from '../../../shared/ui/toast/toast-store';
import {
  useFileGoldSignedPaper,
  useGoldSignedPapers,
  useWithdrawGoldSignedPaper,
} from '../api/gold-queries';
import { fetchSignedPaper } from '../api/gold-api';
import { fmtDateTime } from '../lib/gold-format';
import { useGoldConfirm } from './GoldConfirm';

/** Who files a signed copy and who withdraws one; the server holds the same table. */
const GRANTS: Record<GoldSignedPaperKind, { file: string; withdraw: string }> = {
  receiving: { file: 'goldReceiving.print', withdraw: 'goldReceiving.edit' },
  delivery: { file: 'goldDelivery.print', withdraw: 'goldDelivery.edit' },
  transfer: { file: 'goldTransfer.print', withdraw: 'goldTransfer.edit' },
  controlReport: { file: 'goldReport.fileSigned', withdraw: 'goldReport.fileSigned' },
};

/**
 * The signed copies of the rows on screen, in one request; each row asks for its own. `undefined` is
 * a paper with no copy; `null` is not known yet, and draws no button: filing then would replace a
 * copy nobody had been shown.
 */
type SignedCopy = GoldSignedPaperDto | null | undefined;

export const useSignedCopies = (
  kind: GoldSignedPaperKind,
  refs: readonly string[],
): ((ref: string) => SignedCopy) => {
  const { data, isPlaceholderData } = useGoldSignedPapers(kind, refs);
  return useMemo(() => {
    const unknown = data === undefined || isPlaceholderData;
    return (ref: string) =>
      data?.find((paper) => paper.ref === ref) ?? (unknown ? null : undefined);
  }, [data, isPlaceholderData]);
};

/** A file picker dressed as a button: what is picked is filed at once. */
export const FileSignedCopy = ({
  kind,
  refId,
  look = 'button',
  size = 'sm',
  children,
}: {
  kind: GoldSignedPaperKind;
  refId: string;
  look?: 'button' | 'icon';
  size?: 'sm' | 'md';
  children?: ReactNode;
}): JSX.Element | null => {
  const t = useT();
  const can = useCan();
  const file = useFileGoldSignedPaper(kind);
  const inputRef = useRef<HTMLInputElement>(null);
  if (!can(GRANTS[kind].file)) return null;
  const label = t('gold.signed.upload');
  const pick = async (picked: File | undefined): Promise<void> => {
    if (picked === undefined) return;
    try {
      await file.mutateAsync({ ref: refId, file: picked });
      toast.success(t('gold.signed.uploaded'));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('common.error'));
    }
  };
  return (
    <>
      <Button
        variant={look === 'icon' ? 'ghost' : 'secondary'}
        size={size}
        loading={file.isPending}
        aria-label={label}
        title={label}
        {...(look === 'button' ? { leftIcon: <UploadIcon className="h-4 w-4" /> } : {})}
        onClick={() => inputRef.current?.click()}
      >
        {look === 'icon' ? <UploadIcon className="h-4 w-4" /> : (children ?? label)}
      </Button>
      <input
        ref={inputRef}
        type="file"
        accept={GOLD_SIGNED_PAPER_MIME_TYPES.join(',')}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const picked = e.target.files?.[0];
          e.target.value = '';
          void pick(picked);
        }}
      />
    </>
  );
};

/** The copy itself, as an address the page can show, while the dialog is open. */
const useCopyUrl = (
  paper: GoldSignedPaperDto | null,
): { url: string | null; failed: boolean; retry: () => void } => {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const { kind, id, uploadedAt } = paper ?? { kind: null, id: null, uploadedAt: null };
  useEffect(() => {
    setUrl(null);
    setFailed(false);
    if (kind === null || id === null) return;
    let live = true;
    let made: string | null = null;
    fetchSignedPaper(kind, id)
      .then((blob) => {
        if (!live) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
      if (made !== null) URL.revokeObjectURL(made);
    };
    // `uploadedAt` too: a replaced copy keeps its id.
  }, [kind, id, uploadedAt, attempt]);
  return { url, failed, retry: () => setAttempt((n) => n + 1) };
};

export const SignedCopyDialog = ({
  paper,
  title,
  onClose,
}: {
  paper: GoldSignedPaperDto;
  title: string;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const can = useCan();
  const locale = useAppSelector((state) => state.locale.locale);
  const { url, failed, retry } = useCopyUrl(paper);
  const withdraw = useWithdrawGoldSignedPaper(paper.kind);
  const { confirm, confirmElement } = useGoldConfirm();

  const remove = async (): Promise<void> => {
    const sure = await confirm({
      message: t('gold.signed.withdrawPrompt'),
      confirmLabel: t('gold.common.delete'),
      danger: true,
    });
    if (!sure) return;
    try {
      await withdraw.mutateAsync(paper.id);
      toast.success(t('gold.signed.withdrawn'));
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('common.error'));
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="xl"
      title={title}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="flex flex-wrap gap-2">
            {can(GRANTS[paper.kind].withdraw) && (
              <Button
                variant="ghost-danger"
                leftIcon={<TrashIcon className="h-4 w-4" />}
                onClick={() => void remove()}
              >
                {t('gold.common.delete')}
              </Button>
            )}
            <FileSignedCopy kind={paper.kind} refId={paper.ref} size="md">
              {t('gold.signed.replace')}
            </FileSignedCopy>
          </span>
          <span className="flex flex-wrap gap-2">
            {url !== null && (
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-10 items-center rounded-lg px-4 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {t('gold.signed.openFull')}
              </a>
            )}
            <Button variant="secondary" onClick={onClose}>
              {t('common.close')}
            </Button>
          </span>
        </div>
      }
    >
      <p className="mb-3 text-sm text-slate-500 dark:text-slate-400">
        {t('gold.signed.filedBy', {
          name: paper.uploadedByName ?? '—',
          date: fmtDateTime(paper.uploadedAt, locale),
        })}
      </p>
      {failed ? (
        <div className="space-y-3 py-10 text-center">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {t('gold.signed.loadFailed')}
          </p>
          <Button variant="secondary" size="sm" onClick={retry}>
            {t('common.retry')}
          </Button>
        </div>
      ) : url === null ? (
        <LoadingState />
      ) : paper.mime === 'application/pdf' ? (
        <iframe src={url} title={title} className="h-[70vh] w-full rounded-md bg-white" />
      ) : (
        <img
          src={url}
          alt={title}
          className="mx-auto max-h-[70vh] max-w-full rounded-md bg-white object-contain"
        />
      )}
      {confirmElement}
    </Dialog>
  );
};

/**
 * The one control a printed paper needs after printing: file the signed copy, then read it.
 * `title` names the paper in the dialog («إيصال الدخول RCV-0007»).
 */
export const SignedCopyControl = ({
  kind,
  refId,
  paper,
  title,
  look = 'icon',
  size = 'sm',
}: {
  kind: GoldSignedPaperKind;
  refId: string;
  paper: SignedCopy;
  title: string;
  look?: 'button' | 'icon';
  size?: 'sm' | 'md';
}): JSX.Element | null => {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (paper === null) return null;
  if (paper === undefined) {
    return <FileSignedCopy kind={kind} refId={refId} look={look} size={size} />;
  }
  return (
    <>
      <button
        type="button"
        data-signed-stamp=""
        title={t('gold.signed.view')}
        aria-label={`${t('gold.signed.view')}: ${title}`}
        onClick={() => {
          setOpen(true);
        }}
      >
        {t('gold.signed.stamp')}
      </button>
      {open && (
        <SignedCopyDialog
          paper={paper}
          title={`${t('gold.signed.title')} · ${title}`}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
};

/** The same control where one record is open on its own, so it looks up its own copy. */
export const RecordSignedCopy = ({
  kind,
  refId,
  title,
  size,
}: {
  kind: GoldSignedPaperKind;
  refId: string;
  title: string;
  size?: 'sm' | 'md';
}): JSX.Element | null => {
  const signedOf = useSignedCopies(kind, [refId]);
  return (
    <SignedCopyControl
      kind={kind}
      refId={refId}
      paper={signedOf(refId)}
      title={title}
      look="button"
      {...(size === undefined ? {} : { size })}
    />
  );
};
