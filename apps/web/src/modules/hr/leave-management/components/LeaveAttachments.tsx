// A leave request's files — the sick-leave medical certificate, a supporting paper — for whoever
// may open the request (the server answers the list and the bytes by the same rule as the request
// itself). The bytes are guarded, so they are fetched with the session and saved under the name
// they were uploaded with. A file still being scanned, or found infected, is not served: it says so
// and offers no download.
import { type LeaveAttachmentDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { formatDate } from '../../../../shared/lib/format';
import { Badge, Button, ErrorState, LoadingState } from '../../../../shared/ui';
import { DownloadIcon, FileIcon } from '../../../../shared/ui/icons';
import { toast } from '../../../../shared/ui/toast/toast-store';
import { downloadLeaveAttachment } from '../api/leave-api';
import { useLeaveAttachments } from '../api/leave-queries';

export const LeaveAttachments = ({
  requestId,
  count,
}: {
  requestId: string;
  /** How many files the request lists; none means nothing to fetch. */
  count: number;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const {
    data: files = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useLeaveAttachments(requestId, count > 0);

  if (count === 0) {
    return (
      <p className="text-sm text-slate-500 dark:text-slate-400">
        {t('leave.detail.noAttachments')}
      </p>
    );
  }
  if (isLoading) return <LoadingState />;
  if (isError) return <ErrorState error={error} onRetry={() => void refetch()} />;

  const download = async (file: LeaveAttachmentDto): Promise<void> => {
    try {
      await downloadLeaveAttachment(requestId, file);
    } catch {
      toast.error(t('leave.detail.downloadFailed'));
    }
  };

  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {files.map((file) => (
        <li key={file.id} className="flex items-center gap-3 py-2 text-sm">
          <FileIcon className="h-4 w-4 shrink-0 text-slate-400" />
          <div className="min-w-0 flex-1">
            {/* The name in its own direction on a flex child that cuts itself: the line keeps the
                page's side, above the date, and a long name loses its end, not its beginning — the
                project's way (`PurchaseRequestAttachments.tsx`). */}
            <p className="flex font-medium text-slate-800 dark:text-slate-100">
              <span dir="ltr" className="min-w-0 truncate">
                {file.name}
              </span>
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {formatDate(file.uploadedAt, locale)}
            </p>
          </div>
          {file.scanStatus === 'pending' ? (
            <Badge tone="warning" size="sm">
              {t('leave.detail.scanPending')}
            </Badge>
          ) : file.scanStatus === 'blocked' ? (
            <Badge tone="danger" size="sm">
              {t('leave.detail.scanBlocked')}
            </Badge>
          ) : (
            <Button
              size="icon"
              variant="ghost"
              onClick={() => void download(file)}
              aria-label={`${t('common.download')} — ${file.name}`}
              title={t('common.download')}
            >
              <DownloadIcon className="h-4 w-4" />
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
};
