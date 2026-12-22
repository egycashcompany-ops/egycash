// How many people are on screen and what is narrowing them, each narrowing taken off with a press.
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { formatNumber } from '../../../../shared/lib/format';
import { CloseIcon } from '../../../../shared/ui/icons';
import { NOTHING_PICKED, STATE_LABEL, type Pick } from './GroupDoors';

export const ShownNow = ({
  count,
  search,
  pick,
  onChange,
}: {
  count: number | undefined;
  search: string;
  pick: Pick;
  onChange: (next: { search: string; pick: Pick }) => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((s) => s.locale.locale);
  const { group, state } = pick;
  const on: { key: string; label: string; off: () => void }[] = [
    ...(group === null
      ? []
      : [
          {
            key: 'group',
            label: t(`inquiry.group.${group}`),
            off: () => onChange({ search, pick: NOTHING_PICKED }),
          },
        ]),
    ...(group === null || state === null
      ? []
      : [
          {
            key: 'state',
            label: t(STATE_LABEL[group](state)),
            off: () => onChange({ search, pick: { group, state: null } }),
          },
        ]),
    ...(search === ''
      ? []
      : [{ key: 'search', label: search, off: () => onChange({ search: '', pick }) }]),
  ];
  return (
    <div className="iq-now">
      <strong role="status">
        {count === undefined ? '' : t('inquiry.count', { n: formatNumber(count, locale) })}
      </strong>
      {on.map(({ key, label, off }) => (
        <button
          key={key}
          type="button"
          className="iq-on"
          aria-label={t('inquiry.remove', { name: label })}
          onClick={off}
        >
          <span dir="auto">{label}</span>
          <CloseIcon />
        </button>
      ))}
      {on.length > 0 && (
        <button
          type="button"
          className="iq-clear"
          onClick={() => onChange({ search: '', pick: NOTHING_PICKED })}
        >
          {t('common.filters.clearAll')}
        </button>
      )}
    </div>
  );
};
