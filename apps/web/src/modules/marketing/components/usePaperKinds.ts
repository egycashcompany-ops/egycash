// The kinds a paper may be filed as, for the shared papers card: those in use, or why there is none to
// choose. A client's papers and a contract's have the one list.
import { type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { localized } from '../../../shared/lib/format';
import { type PaperKinds } from '../../../shared/ui/RecordPapers';
import { useWholeList } from '../api/lists-queries';

/** `enabled`: only who may file a paper chooses its kind. */
export const usePaperKinds = (words: string, enabled: boolean): PaperKinds => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const kinds = useWholeList('paperKinds', enabled);
  const offered = (kinds.data ?? []).filter((kind) => kind.isActive);
  return {
    options: offered.map((kind) => ({ value: kind.id, label: localized(kind.name, locale) })),
    loading: kinds.data === undefined && kinds.isFetching,
    problem:
      kinds.data === undefined && kinds.isError && !kinds.isFetching
        ? t(`${words}.kindsFailed`)
        : kinds.data !== undefined && offered.length === 0
          ? t(`${words}.noKinds`)
          : undefined,
    onOpen: () => {
      if (kinds.isError) void kinds.refetch();
    },
  };
};
