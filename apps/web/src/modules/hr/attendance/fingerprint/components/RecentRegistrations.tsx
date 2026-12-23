// The last registrations and transfers at the reader's branches, newest first.
import { type HrFpRequestDto, type HrFpTransferDto } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { formatDateTime, toReaderDigits } from '../../../../../shared/lib/format';
import { StatusBadge } from '../../../../../shared/ui/Badge';
import { requestOpen, transferOpen } from '../lib/registration';

const LISTED = 12;

export const RecentRegistrations = ({
  requests,
  transfers,
}: {
  requests: HrFpRequestDto[];
  transfers: HrFpTransferDto[];
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((s) => s.locale.locale);
  const rows = [
    ...requests.map((r) => ({
      id: r.id,
      name: r.personName,
      userId: r.userId,
      what:
        r.kind === 'add_person' || r.finger === null
          ? t(`it.fp.kind.${r.kind}`)
          : `${t(r.finger < 5 ? 'it.fp.m.enrol.left' : 'it.fp.m.enrol.right')} · ${t(`it.fp.finger.${String(r.finger)}`)}`,
      machine: r.machineName,
      at: r.createdAt,
      message: r.message,
      ok: r.status === 'succeeded',
      open: requestOpen(r),
      status: t(`it.fp.status.${r.status}`),
    })),
    ...transfers.map((x) => ({
      id: x.id,
      name: x.personName,
      userId: x.userId,
      what: t('attendance.fpReg.transfer.recent', { machine: x.fromMachineName }),
      machine: x.toMachineName,
      at: x.createdAt,
      message: x.message,
      ok: x.status === 'done',
      open: transferOpen(x),
      status: t(`attendance.fpReg.transfer.status.${x.status}`),
    })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, LISTED);
  if (rows.length === 0)
    return (
      <p className="px-5 pb-5 text-sm text-slate-500 dark:text-slate-400">
        {t('attendance.fpReg.recentNone')}
      </p>
    );
  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-5 py-3 text-sm">
          <span className="min-w-0 flex-1 basis-56">
            <span className="font-medium text-slate-900 dark:text-slate-100">
              {r.name ?? t('it.fp.noName')}
            </span>{' '}
            <bdi className="text-slate-500 dark:text-slate-400">
              {toReaderDigits(r.userId, locale)}
            </bdi>
            <span className="block text-slate-600 dark:text-slate-300">{r.what}</span>
          </span>
          <span className="text-slate-600 dark:text-slate-300">{r.machine}</span>
          <span className="text-slate-500 dark:text-slate-400">{formatDateTime(r.at, locale)}</span>
          <span title={r.message ?? undefined}>
            <StatusBadge tone={r.ok ? 'success' : r.open ? 'info' : 'danger'} label={r.status} />
          </span>
        </li>
      ))}
    </ul>
  );
};
