// How a time was recorded: a finger on a machine, a phone inside an approved area (named), or HR's hand.
import type { AttendanceTimeOriginDto } from '@ecms/contracts';
import { FingerprintIcon, PhoneIcon, PinIcon } from '../../../../shared/ui/icons';
import { useViewLabels } from './view-labels';

export const RecordedBy = ({
  by,
}: {
  by: AttendanceTimeOriginDto | null | undefined;
}): JSX.Element | null => {
  const { t } = useViewLabels();
  if (by == null) return null;
  return (
    <span className="ds-by" data-by={by.source}>
      {by.source === 'device' && <FingerprintIcon />}
      {by.source === 'mobile' && <PhoneIcon />}
      {t(`source.${by.source}`)}
      {by.area !== null && (
        <span title={by.area}>
          <PinIcon />
          {by.area}
        </span>
      )}
    </span>
  );
};
