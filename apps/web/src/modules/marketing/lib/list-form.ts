// The form of a row of the three short lists (design §5.3), mirroring the contracts: what the dialog
// holds as text, the body a create sends and the fields an edit changes. Pure.
import {
  MASTER_NAME_MAX,
  type CreateMarketingArea,
  type CreateMarketingListRow,
  type CreateMarketingService,
  type MarketingServiceLine,
  type UpdateMarketingListRow,
} from '@ecms/contracts';
import { type MarketingRow } from '../api/lists-api';
import { type MarketingList } from '../api/marketing-keys';

export const NAME_MAX = MASTER_NAME_MAX;

export interface ListRowForm {
  nameAr: string;
  nameEn: string;
  /** Digits only; empty is 0, the contract's default. */
  sortOrder: string;
  /** A service's; '' until chosen, and on the other two lists. */
  line: MarketingServiceLine | '';
  /** The area an area is inside; '' for none, and on the other two lists. */
  insideAreaId: string;
  isActive: boolean;
}

export const listRowFormFrom = (row: MarketingRow | null): ListRowForm => ({
  nameAr: row?.name.ar ?? '',
  nameEn: row?.name.en ?? '',
  sortOrder: row === null ? '' : String(row.sortOrder),
  line: row?.line ?? '',
  insideAreaId: row?.insideAreaId ?? '',
  isActive: row?.isActive ?? true,
});

/** The most the contract takes. */
const SORT_ORDER_MAX = 100_000;

/** The sort order the box holds, an empty one as 0; NaN when it is no whole number the list takes. */
export const sortOrderOf = (text: string): number => {
  const value = text.trim();
  if (value === '') return 0;
  return /^\d+$/u.test(value) && Number(value) <= SORT_ORDER_MAX ? Number(value) : Number.NaN;
};

export const listRowRequired = (
  form: ListRowForm,
  list: MarketingList,
): { nameAr: boolean; nameEn: boolean; line: boolean } => ({
  nameAr: form.nameAr.trim() !== '',
  nameEn: form.nameEn.trim() !== '',
  line: list !== 'services' || form.line !== '',
});

const nameOf = (form: ListRowForm) => ({ ar: form.nameAr.trim(), en: form.nameEn.trim() });

export const listRowCreateBody = (
  form: ListRowForm,
): CreateMarketingListRow | CreateMarketingService | CreateMarketingArea => ({
  name: nameOf(form),
  sortOrder: sortOrderOf(form.sortOrder),
  ...(form.line === '' ? {} : { line: form.line }),
  ...(form.insideAreaId === '' ? {} : { insideAreaId: form.insideAreaId }),
});

/**
 * What an edit changes, and nothing else. A service's line and the area an area is inside are not among
 * them: they never change.
 */
export const listRowChanges = (
  form: ListRowForm,
  row: MarketingRow,
): Omit<UpdateMarketingListRow, 'version'> => {
  const name = nameOf(form);
  const sortOrder = sortOrderOf(form.sortOrder);
  return {
    ...(name.ar === row.name.ar && name.en === row.name.en ? {} : { name }),
    ...(sortOrder === row.sortOrder ? {} : { sortOrder }),
    ...(form.isActive === row.isActive ? {} : { isActive: form.isActive }),
  };
};
