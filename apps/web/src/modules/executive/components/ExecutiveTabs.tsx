// The strip of names at the head of three of the module's pages — the app's own tab strip.
import { useT } from '../../../platform/localization/useT';
import { cn } from '../../../shared/lib/cn';

export const ExecutiveTabs = ({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string;
  tabs: readonly { key: string; label: string; count?: number }[];
  value: string;
  onChange: (key: string) => void;
}): JSX.Element => {
  const t = useT();
  return (
    <div
      className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800"
      role="tablist"
      aria-label={label}
    >
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          role="tab"
          aria-selected={tab.key === value}
          onClick={() => onChange(tab.key)}
          className={cn(
            'rounded-t-lg px-4 py-2 text-sm',
            tab.key === value
              ? 'border-b-2 border-brand-600 font-semibold text-brand-700 dark:text-brand-300'
              : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300',
          )}
        >
          {tab.count === undefined
            ? tab.label
            : t('executive.tab.counted', { label: tab.label, count: tab.count })}
        </button>
      ))}
    </div>
  );
};
