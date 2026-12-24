// The tabs of a Marketing screen, after Administrative Affairs' catalogs: the tab is the address's
// (`?tab=`), and the page's own to read and to change.
export const MarketingTabs = <Tab extends string>({
  tabs,
  current,
  label,
  onChange,
}: {
  tabs: readonly { key: Tab; label: string }[];
  current: Tab;
  /** The tablist's accessible name. */
  label: string;
  onChange: (tab: Tab) => void;
}): JSX.Element => (
  <div
    className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800"
    role="tablist"
    aria-label={label}
  >
    {tabs.map((tab) => (
      <button
        key={tab.key}
        role="tab"
        aria-selected={current === tab.key}
        type="button"
        data-marketing-tab={tab.key}
        onClick={() => onChange(tab.key)}
        className={`rounded-t-lg px-4 py-2 text-sm ${
          current === tab.key
            ? 'border-b-2 border-brand-600 font-semibold text-brand-700 dark:text-brand-300'
            : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
        }`}
      >
        {tab.label}
      </button>
    ))}
  </div>
);
