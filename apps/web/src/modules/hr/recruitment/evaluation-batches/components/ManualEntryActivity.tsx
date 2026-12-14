// «السجل» under the hand-added list of a security-check batch: who added, removed or opened the
// national-ID card of whom, and when — newest first, read from the audit trail (each act has its
// own audit verb). The national ID was masked when the row was written; the whole number is never
// here. Shown only to holders of `securityCheck.addToList` / `securityCheck.viewIdCard`, or to
// whoever reads the audit log anyway (`auditLog.view`) — the page decides, the server refuses too.
import { type BatchManualEntryAct, type Locale } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { ActorLink } from '../../../../../platform/directory/ActorLink';
import { Card, CardBody, CardHeader } from '../../../../../shared/ui/Card';
import { type Tone } from '../../../../../shared/ui/Badge';
import { Timeline } from '../../../../../shared/ui/Timeline';
import { formatDateTime } from '../../../../../shared/lib/format';
import { useBatchManualEntryActivity } from '../api/evaluation-batch-queries';

const TONE: Record<BatchManualEntryAct, Tone> = {
  added: 'success',
  removed: 'danger',
  cardViewed: 'info',
};

export const ManualEntryActivity = ({ batchId }: { batchId: string }): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { data = [], isLoading } = useBatchManualEntryActivity(batchId, true);
  if (isLoading || data.length === 0) return null;

  return (
    <Card data-manual-activity>
      <CardHeader title={t('batches.manual.activity.title')} description={t('batches.manual.activity.hint')} />
      <CardBody>
        <Timeline
          entries={data.map((row) => ({
            id: row.id,
            title: t(`batches.manual.activity.${row.act}`, { name: row.name ?? '—' }),
            ...(row.nationalIdMasked === null ? {} : { meta: row.nationalIdMasked }),
            tone: TONE[row.act],
            actor: <ActorLink actor={row.actor} />,
            at: formatDateTime(row.at, locale),
          }))}
        />
      </CardBody>
    </Card>
  );
};
