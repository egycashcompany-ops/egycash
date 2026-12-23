// The dashboard and the filter in one: everybody, then each group with its number. Nothing is picked
// until it is pressed; pressing it again, or «الكل», shows everybody.
import {
  INQUIRY_GROUPS,
  INQUIRY_STATES,
  type InquiryGroup,
  type InquirySummaryDto,
} from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { formatNumber } from '../../../../shared/lib/format';
import { Skeleton } from '../../../../shared/ui/Skeleton';
import { GroupTile } from './group-icons';

/** Each state in the words its own page uses. */
export const STATE_LABEL: Record<InquiryGroup, (state: string) => string> = {
  applicants: (state) => `applicants.status.${state}`,
  employees: (state) => `inquiry.state.${state}`,
  past: (state) => `pastApplications.outcome.${state}`,
};

export interface Pick {
  group: InquiryGroup | null;
  state: string | null;
}
export const NOTHING_PICKED: Pick = { group: null, state: null };

const Door = ({
  of,
  count,
  pressed,
  onPress,
}: {
  of: InquiryGroup | 'all';
  count: number | undefined;
  pressed: boolean;
  onPress: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((s) => s.locale.locale);
  return (
    <button type="button" className="iq-door" aria-pressed={pressed} onClick={onPress}>
      <GroupTile of={of} />
      <span className="min-w-0">
        {count === undefined ? (
          <Skeleton className="h-8 w-14" />
        ) : (
          <b>{formatNumber(count, locale)}</b>
        )}
        <i>{t(`inquiry.group.${of}`)}</i>
      </span>
    </button>
  );
};

export const GroupDoors = ({
  summary,
  pick: { group, state },
  onPick,
}: {
  summary: InquirySummaryDto | undefined;
  pick: Pick;
  onPick: (pick: Pick) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((s) => s.locale.locale);
  const open = INQUIRY_GROUPS.filter((g) => summary === undefined || summary[g] !== null);
  return (
    <section className="iq-panel" aria-label={t('inquiry.show')}>
      <div className="iq-doors">
        {open.length > 1 && (
          <Door
            of="all"
            count={summary?.all}
            pressed={group === null}
            onPress={() => onPick(NOTHING_PICKED)}
          />
        )}
        {open.map((g) => (
          <Door
            key={g}
            of={g}
            count={summary?.[g]?.total}
            pressed={group === g}
            onPress={() => onPick(group === g ? NOTHING_PICKED : { group: g, state: null })}
          />
        ))}
      </div>
      {group !== null && (
        <div className="iq-chips">
          {INQUIRY_STATES[group].map((s) => (
            <button
              key={s}
              type="button"
              className="iq-chip"
              aria-pressed={state === s}
              onClick={() => onPick({ group, state: state === s ? null : s })}
            >
              {t(STATE_LABEL[group](s))}
              <span className="n">{formatNumber(summary?.[group]?.states[s] ?? 0, locale)}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
};
