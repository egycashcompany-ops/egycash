// Where a phone punch was made — «عرض على الخريطة» beside a phone's scan in the attendance record.
//
// The refused-attempt dialog's little sister: the same map and the same words, for a punch that was
// accepted. It only shows. The areas are drawn for a reader who may see them (`attendanceArea.view`);
// anybody else reads the area's name, which the scan itself carries, and sees the point alone.
import { type Locale } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useCan } from '../../../../../platform/rbac/Can';
import { useAppSelector } from '../../../../../store';
import { Button, Dialog } from '../../../../../shared/ui';
import { type PlacedScan } from '../../view-model';
import { useAttendanceAreas } from '../mobile-attendance-api';
import {
  Detail,
  Muted,
  attemptAccuracyText,
  attemptClock,
  attemptDay,
} from './AttemptDetailDialog';
import { PhoneCoordinates, PhonePositionMap } from './PhonePosition';

/** The punch a page opened, with its person's name as the page had it when it was pressed. */
export interface OpenedPunch {
  scan: PlacedScan;
  /** Empty for a login with no employee file. */
  name: string;
}

/** Everything the dialog shows, without the dialog — so a render outside a browser can read it. */
export const PunchPlace = ({ scan }: { scan: PlacedScan }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const seesAreas = useCan()('attendanceArea.view');
  const areas = useAttendanceAreas(seesAreas);
  const { place } = scan;
  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
        <Detail label={t('attendance.place.area')}>
          {place.areaName === null ? (
            <Muted>{t('attendance.attempts.detail.notRecorded')}</Muted>
          ) : (
            <bdi>{place.areaName}</bdi>
          )}
        </Detail>
        <Detail label={t('attendance.attempts.detail.accuracy')}>
          <span className="tabular-nums">
            {attemptAccuracyText(place.accuracyMeters, locale, t)}
          </span>
        </Detail>
        <Detail label={t('attendance.attempts.detail.coordinates')}>
          <PhoneCoordinates position={place} />
        </Detail>
      </dl>
      <PhonePositionMap
        label={t('attendance.place.map')}
        position={place}
        areas={seesAreas ? areas.data : null}
        areasFailed={areas.isError}
        areaId={place.areaId}
      />
    </div>
  );
};

export const PunchPlaceDialog = ({
  punch: { scan, name },
  onClose,
  overPopUp = false,
}: {
  punch: OpenedPunch;
  onClose: () => void;
  /** Open over the daily board's pop-up: on a touch screen a tap beside the map, closing it, would
   *  go on to press the pop-up's own button under the finger. The × and «إغلاق» close it there. */
  overPopUp?: boolean;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      dismissOnOutsideClick={!overPopUp}
      title={
        scan.direction === 'out' ? t('attendance.place.titleOut') : t('attendance.place.titleIn')
      }
      description={[name, attemptClock(scan.at, locale), attemptDay(scan.at, locale)]
        .filter((part) => part !== '')
        .join(' · ')}
      footer={
        <Button variant="secondary" onClick={onClose}>
          {t('common.close')}
        </Button>
      }
    >
      <PunchPlace scan={scan} />
    </Dialog>
  );
};
