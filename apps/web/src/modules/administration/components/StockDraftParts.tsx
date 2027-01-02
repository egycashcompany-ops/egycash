// What the editors of the stock documents' drafts say alike around their own boxes (P5 plan §9.4): the red
// box over the form with its ways out, the draft that could not be read again, the store a draft keeps, and
// why one can no longer be edited. Lifted out of the adjustment's editor (P5.W1c) for the opening balance's
// (P5.W2), the goods receipt's (P5.W3b), the supplier return's (P5.W4b), the stock issue's (P6.W3b) and the
// stock return's (P6.W4b). They hold nothing: each editor owns its form, its words and its saves.
import { forwardRef } from 'react';
import { Link } from 'react-router-dom';
import { type AdministrationAvailableActionDto, type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { PageContainer } from '../../../platform/layout/PageContainer';
import { localized } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { EmptyState } from '../../../shared/ui/states/EmptyState';
import { type OrderStore } from '../lib/purchase-order-form';
import { actOf } from '../lib/purchase-request-view';

const LINK = 'text-sm font-medium text-brand-700 underline dark:text-brand-300';
const ALERT =
  'flex flex-col items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:flex-row sm:items-center sm:gap-x-3 dark:bg-red-950/40 dark:text-red-300';

/** The sentence beside a full list's button, red past the most it takes: a Save stopped for it focuses it. */
export const capTone = (over: boolean): string =>
  over
    ? 'text-sm text-red-600 focus:outline-none dark:text-red-400'
    : 'text-sm text-slate-500 focus:outline-none dark:text-slate-400';

/** The draft that could not be read again, in words, and how to ask once more. */
export interface Behind {
  words: string;
  fetching: boolean;
  retry: () => void;
}

interface WayOut {
  to: string;
  label: string;
}

/**
 * What the last save was refused for, or why nothing can be saved. Its links open in a tab of their own, so
 * the form waits here; `retry` is there where the draft is to be read again, and the form rebased.
 */
export const DraftAlert = forwardRef<
  HTMLDivElement,
  { words: string; links: readonly WayOut[]; retry: { loading: boolean; press: () => void } | null }
>(({ words, links, retry }, ref) => {
  const t = useT();
  return (
    <div ref={ref} role="alert" data-administration-refusal="" className={ALERT}>
      <p className="min-w-0 whitespace-pre-line sm:flex-1">{words}</p>
      {links.map(({ to, label }) => (
        <Link key={to} to={to} target="_blank" rel="noreferrer" className={LINK}>
          {label}
        </Link>
      ))}
      {retry !== null && (
        <Button size="sm" variant="secondary" loading={retry.loading} onClick={retry.press}>
          {t('common.retry')}
        </Button>
      )}
    </div>
  );
});
DraftAlert.displayName = 'DraftAlert';

/** Over a form kept open: the draft under it could not be read again. */
export const DraftUnread = ({
  mark,
  behind,
}: {
  mark: Record<`data-${string}`, string>;
  behind: Behind;
}): JSX.Element => {
  const t = useT();
  return (
    <div role="alert" {...mark} className={ALERT}>
      <p className="min-w-0 sm:flex-1">{behind.words}</p>
      <Button size="sm" variant="secondary" loading={behind.fetching} onClick={behind.retry}>
        {t('common.retry')}
      </Button>
    </div>
  );
};

/** A stored draft's store, which it keeps for good: text, where a new document asks for it. */
export const DraftStore = ({
  mark,
  store,
}: {
  mark: Record<`data-${string}`, string>;
  store: OrderStore;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <div className="space-y-1.5" {...mark}>
      <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
        {t('administration.stockAdjustments.fields.warehouse')}
      </p>
      <p className="flex flex-wrap items-center gap-x-2 text-sm text-slate-800 dark:text-slate-100">
        <span dir="auto">{localized(store.name, locale)}</span>
        <span
          dir="ltr"
          className="whitespace-nowrap font-mono text-xs text-slate-500 dark:text-slate-400"
        >
          {store.code}
        </span>
        {store.branchName !== null && <span>— {localized(store.branchName, locale)}</span>}
      </p>
    </div>
  );
};

/** In place of a form: a document that cannot be edited, why where the server says, and its record. */
export const DraftShut = ({
  title,
  reason,
  record,
}: {
  title: string;
  reason: string | null;
  record: WayOut;
}): JSX.Element => (
  <PageContainer>
    <EmptyState
      title={title}
      {...(reason === null ? {} : { description: reason })}
      action={
        <Link to={record.to} className={LINK}>
          {record.label}
        </Link>
      }
    />
  </PageContainer>
);

/**
 * Why nothing can be saved on a draft now, or null while it can: a word to stand over Save, and the whole
 * for the red box, which names what the document has become once it is no draft.
 */
export const whyNotEditable = <Status extends string>(
  record: { status: Status; availableActions: AdministrationAvailableActionDto[] } | null,
  say: {
    notEditable: string;
    reason: (reason: string) => string;
    movedOn: (status: Status) => string;
  },
): { word: string; whole: string } | null => {
  if (record === null) return null;
  const act = actOf(record, 'edit');
  if (act?.enabled === true) return null;
  const word = act === undefined || act.reason === null ? say.notEditable : say.reason(act.reason);
  return { word, whole: record.status === 'draft' ? word : say.movedOn(record.status) };
};
