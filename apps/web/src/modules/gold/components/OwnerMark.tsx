// An owner's name with its logo beside it — so a fund or company is recognised at a glance in every
// list, chart and filter, not only read.
//
// Rows (bars, receipts, keys…) carry the owner's id and name but not its logo, so the logo is looked
// up from the owner catalogue. That catalogue is the same query the owner pickers already make, so
// this costs no extra request on a screen that filters by owner.
import { useMemo } from 'react';
import { useGoldCompanies } from '../api/gold-queries';
import { CompanyLogo } from './CompanyLogo';

export const useOwnerLogos = (): ReadonlyMap<string, string | null> => {
  const { data } = useGoldCompanies({ pageSize: 100 });
  return useMemo(
    () => new Map((data?.items ?? []).map((company) => [company.id, company.logoFileId] as const)),
    [data],
  );
};

export const OwnerMark = ({
  companyId,
  name,
  size = 28,
}: {
  companyId: string | null;
  name: string;
  size?: number;
}): JSX.Element => {
  const logos = useOwnerLogos();
  const fileId = companyId === null ? null : (logos.get(companyId) ?? null);
  return <CompanyLogo fileId={fileId} name={name} size={size} />;
};

/** The owner as a table cell or label: logo, then name. A row with no owner shows a dash. */
export const OwnerName = ({
  companyId,
  name,
  size = 28,
  className = '',
}: {
  companyId: string | null;
  name: string | null;
  size?: number;
  className?: string;
}): JSX.Element => {
  if (name === null || name === '') return <span>—</span>;
  return (
    <span className={`inline-flex min-w-0 items-center gap-2 ${className}`}>
      <OwnerMark companyId={companyId} name={name} size={size} />
      <span className="truncate">{name}</span>
    </span>
  );
};
