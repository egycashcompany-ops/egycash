// Files into a folder — «يرفع جوا كل فولدر فايلات PDF أو Word أو Excel وحط ليميت 20M», and several at
// once: «إمكانية إن يكون فى رفع لأكثر من ملف مره واحده بدل ملف ملف». Written after Administrative
// Affairs' «إضافة مستند» (`AddPaperDialog`): the shared `FileUpload` picks the files and refuses one
// over 20 MB itself; a file whose name is not PDF, Word or Excel is named beside the field, and the
// picker starts afresh with the others so it never lists what will not be sent. The server checks
// both again, and the contents as well.
//
// One file takes its own name unless another is typed; several each take their own, and a name typed
// before they were several stays its own file's. Any can be changed later. The files are sent one after another (`lib/upload-run.ts`) under one bar. One the
// server refuses does not stop the rest: when the run ends, the files that went up leave the list,
// those that did not stay in it with their reasons, and «رفع» sends them again.
//
// While files are being sent the dialog's Cancel reads «إيقاف»: it, the × and Escape STOP the run
// (`UploadRun.stop`) and leave the dialog open on what was not sent, so a stray Escape loses nothing.
// A stop that waits on the server says so, and pressed again waits no more (`UploadRun.cancel`); once
// the run has ended they close the dialog as ever. Leaving the page stops the run as well.
import { useEffect, useRef, useState } from 'react';
import {
  COMPLIANCE_DOCUMENT_EXTENSIONS,
  COMPLIANCE_DOCUMENT_MAX_MB,
  type Locale,
} from '@ecms/contracts';
import { markActivity } from '../../../platform/auth/idle-session';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { errorMessage } from '../../../shared/lib/errors';
import { FileUpload } from '../../../shared/ui/FileUpload';
import { Field, Input } from '../../../shared/ui/form';
import { useRequiredFields } from '../../../shared/ui/required-fields';
import { toast } from '../../../shared/ui/toast/toast-store';
import { useAddDocument } from '../api/compliance-queries';
import { COMPLIANCE_NAME_MAX, baseNameOf } from '../lib/folder-form';
import {
  failureText,
  listNames,
  readPick,
  startRun,
  type FailedFile,
  type RunEnd,
  type RunProgress,
  type UploadRun,
} from '../lib/upload-run';
import { ComplianceDialogFrame } from './ComplianceDialogFrame';

const ACCEPT = COMPLIANCE_DOCUMENT_EXTENSIONS.join(',');

/** The end of the file field, where it names what it left out — under a list that may be long. */
const endIntoView = (field: HTMLElement | null): void => field?.scrollIntoView?.({ block: 'end' });

export const UploadDocumentDialog = ({
  open,
  folderId,
  folderName,
  onClose,
}: {
  open: boolean;
  folderId: string;
  folderName: string;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [files, setFiles] = useState<File[]>([]);
  const [name, setName] = useState('');
  /** The files the last pick held that are not PDF, Word or Excel, by name. */
  const [refused, setRefused] = useState<string[]>([]);
  /** The run under way, or null: `add.isPending` drops between one file and the next. */
  const [run, setRun] = useState<(RunProgress & { total: number }) | null>(null);
  /** The run was asked to stop, and waits on the file already on the server's side. */
  const [stopping, setStopping] = useState(false);
  const [failed, setFailed] = useState<FailedFile[]>([]);
  // The picker keeps its own list: a fresh one, of the files held here, per opening, after a refused
  // file and after a run that left some.
  const [opening, setOpening] = useState(0);
  /** The name last filled in from a picked file — replaced by the next pick unless it was edited. */
  const [suggested, setSuggested] = useState('');
  /** The file the name box was for when others joined it, and the box went. */
  const [named, setNamed] = useState<File | null>(null);
  const underWay = useRef<UploadRun | null>(null);
  const add = useAddDocument();
  const sending = run !== null;
  const several = files.length > 1;

  useEffect(() => {
    if (!open) return;
    setFiles([]);
    setName('');
    setSuggested('');
    setNamed(null);
    setRefused([]);
    setFailed([]);
    setOpening((n) => n + 1);
  }, [open]);

  useEffect(() => () => underWay.current?.stop(), []);

  const required = useRequiredFields(
    [{ key: 'file', label: t('compliance.upload.file'), ok: files.length > 0 }],
    open,
  );

  const hold = (next: File[]): void => {
    setFiles(next);
    if (next.length > 1) {
      if (!several) setNamed(files[0] ?? null);
      return;
    }
    const only = next[0];
    // One file again: the box comes back with what it held only for the file it held it for. While
    // it stayed in sight, the name follows the file until the person writes their own.
    const keeps = several ? only === named : name.trim() !== '' && name !== suggested;
    if (keeps) return;
    const own = only === undefined ? '' : baseNameOf(only.name).slice(0, COMPLIANCE_NAME_MAX);
    setName(own);
    setSuggested(own);
  };

  const pick = (picked: File[]): void => {
    const read = readPick(picked);
    setRefused(read.refused);
    hold(read.kept);
    if (read.kept.length !== picked.length) setOpening((n) => n + 1);
  };

  /** The run in a line: green once all of them are up; cut short or partly refused, told apart. */
  const announce = ({ failed: refusals, left, stopped }: RunEnd, total: number): void => {
    const done = total - left.length;
    if (left.length === 0 && total === 1) toast.success(t('compliance.upload.done'));
    else if (left.length === 0) toast.success(t('compliance.upload.sentOf', { done, total }));
    else if (stopped) toast.info(t('compliance.upload.stopped', { done, total }));
    // None went up: the alert in the dialog says why.
    else if (refusals.length < total) toast.warning(t('compliance.upload.partly', { done, total }));
  };

  const save = async (): Promise<void> => {
    if (files.length === 0 || sending) return;
    const total = files.length;
    setRefused([]);
    setFailed([]);
    setStopping(false);
    setRun({ total, sent: 0, percent: 0 });
    const started = startRun(
      files,
      async (file, options) => {
        await add.mutateAsync({ folderId, file, name: total === 1 ? name : '', ...options });
        // The run is the person's own long task: while it works, their session is not idle.
        markActivity();
      },
      (now) => setRun({ total, ...now }),
    );
    underWay.current = started;
    const ended = await started.ended;
    setRun(null);
    announce(ended, total);
    if (ended.left.length === 0) {
      onClose();
      return;
    }
    setFailed(ended.failed);
    hold(ended.left);
    setOpening((n) => n + 1);
  };

  const stop = (): void => {
    if (stopping) underWay.current?.cancel();
    else underWay.current?.stop();
    setStopping(true);
  };

  return (
    <ComplianceDialogFrame
      open={open}
      onClose={sending ? stop : onClose}
      title={t('compliance.upload.title')}
      description={folderName}
      required={required}
      onSave={save}
      busy={sending}
      saveLabel={t('compliance.upload.save')}
      {...(sending ? { cancelLabel: t('compliance.upload.stop') } : {})}
      // A file taken off the list takes what was refused of it along.
      error={failureText(
        failed.filter(({ file }) => files.includes(file)),
        files.length,
        ({ error, unanswered }) =>
          unanswered === true ? t('compliance.upload.unanswered') : errorMessage(error, locale),
        t,
      )}
    >
      <div key={opening} ref={refused.length > 0 ? endIntoView : null} className="scroll-mb-4">
        <Field
          label={t('compliance.upload.file')}
          hint={t(several ? 'compliance.upload.ownNames' : 'compliance.upload.fileHint', {
            size: COMPLIANCE_DOCUMENT_MAX_MB,
          })}
          required
          missing={required.isMissing('file')}
          error={
            refused.length === 0
              ? undefined
              : t('compliance.upload.wrongType', { names: listNames(refused, t) })
          }
        >
          <FileUpload
            accept={ACCEPT}
            multiple
            maxSizeMb={COMPLIANCE_DOCUMENT_MAX_MB}
            initialFiles={files}
            onFiles={pick}
            disabled={sending}
          />
        </Field>
      </div>
      {!several && (
        <Field label={t('compliance.upload.name')} hint={t('compliance.upload.nameHint')}>
          <Input
            value={name}
            maxLength={COMPLIANCE_NAME_MAX}
            disabled={sending}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
      )}
      {run !== null && (
        // Kept in sight over a list longer than the dialog, down to its edge: the body's `py-4`,
        // whose bottom it takes back (`!`, over the margin the frame's `space-y-4` sets).
        <div className="sticky -bottom-4 !-mb-4 bg-white/95 pb-4 pt-2 dark:bg-slate-900/95">
          {/* There from the start, so what it comes to say is read out. */}
          <div role="status" className="mb-1 text-xs text-slate-600 dark:text-slate-300">
            {stopping
              ? t('compliance.upload.stopping')
              : run.total > 1 &&
                t('compliance.upload.sentOf', { done: run.sent, total: run.total })}
          </div>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={run.percent}
            aria-label={t('compliance.upload.progress')}
            className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
          >
            <div
              className="h-full bg-brand-600 transition-[width]"
              style={{ width: `${String(run.percent)}%` }}
            />
          </div>
        </div>
      )}
    </ComplianceDialogFrame>
  );
};
