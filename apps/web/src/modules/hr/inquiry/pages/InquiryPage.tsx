// «استعلام عن أشخاص» — everybody HR has a record of: applicants, employees and past applicants, on one page
// with one search. It opens on everybody; a group or a state narrows it only when pressed, and what
// is narrowing it is said above the people with a way to take it off. Read only; the notes on somebody
// are read here and written on their page.
//
// The search and the pick live in the URL, so coming back from a person finds the same list. They
// replace the address rather than add to it, so the back button always leaves the page.
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { INQUIRY_GROUPS, INQUIRY_STATES, InquiryGroupSchema } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { NumberedPager } from '../../../../shared/ui/NumberedPager';
import { SearchInput } from '../../../../shared/ui/SearchInput';
import { EmptyState } from '../../../../shared/ui/states/EmptyState';
import { ErrorState } from '../../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../../shared/ui/states/LoadingState';
import { useInquiryList, useInquirySummary } from '../api/inquiry-queries';
import { GroupDoors, type Pick } from '../components/GroupDoors';
import { InquiryFloor } from '../components/look';
import { PeopleList } from '../components/PeopleList';
import { ShownNow } from '../components/ShownNow';

const PAGE_SIZE = 24;

/** The pick an address names; one it cannot name is nobody's, so the page shows everybody. */
const pickOf = (sp: URLSearchParams): Pick => {
  const group = InquiryGroupSchema.safeParse(sp.get('group'));
  if (!group.success) return { group: null, state: null };
  const states: readonly string[] = INQUIRY_STATES[group.data];
  const state = sp.get('state');
  return { group: group.data, state: state !== null && states.includes(state) ? state : null };
};

export const InquiryPage = (): JSX.Element => {
  const t = useT();
  const [sp, setSp] = useSearchParams();
  const search = sp.get('q') ?? '';
  const pick = pickOf(sp);
  const { group, state } = pick;
  const page = Math.max(1, Math.trunc(Number(sp.get('page') ?? '1')) || 1);

  const show = (next: { search: string; pick: Pick; page?: number }): void => {
    const to = new URLSearchParams();
    if (next.search !== '') to.set('q', next.search);
    if (next.pick.group !== null) to.set('group', next.pick.group);
    if (next.pick.state !== null) to.set('state', next.pick.state);
    if ((next.page ?? 1) > 1) to.set('page', String(next.page));
    setSp(to, { replace: true });
  };

  const params = useMemo(
    () => ({ page, pageSize: PAGE_SIZE, search, group, state }),
    [page, search, group, state],
  );
  const summary = useInquirySummary(search);
  const list = useInquiryList(params);
  const nothingToRead =
    summary.data !== undefined && INQUIRY_GROUPS.every((g) => summary.data[g] === null);

  const people = (): JSX.Element => {
    if (list.isError) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />;
    if (list.data === undefined) return <LoadingState />;
    if (list.data.items.length === 0) {
      return (
        <div className="iq-panel">
          <EmptyState title={t('inquiry.empty')} />
        </div>
      );
    }
    return <PeopleList rows={list.data.items} stale={list.isPlaceholderData} />;
  };

  return (
    <InquiryFloor title={t('inquiry.title')} back="/" cards="cards">
      {nothingToRead ? (
        <div className="iq-panel">
          <EmptyState title={t('inquiry.noAccess')} />
        </div>
      ) : (
        <>
          <SearchInput
            className="iq-search"
            value={search}
            onChange={(q) => show({ search: q, pick })}
            placeholder={t('inquiry.search')}
            ariaLabel={t('inquiry.search')}
            textScale="comfortable"
          />
          <GroupDoors
            summary={summary.data}
            pick={pick}
            onPick={(next) => show({ search, pick: next })}
          />
          <ShownNow
            count={list.data?.meta.totalItems}
            search={search}
            pick={pick}
            onChange={show}
          />
          {people()}
          {list.data !== undefined && list.data.meta.totalPages > 1 && (
            <div className="iq-panel px-5">
              <NumberedPager
                meta={list.data.meta}
                onPageChange={(p) => show({ search, pick, page: p })}
              />
            </div>
          )}
        </>
      )}
    </InquiryFloor>
  );
};
