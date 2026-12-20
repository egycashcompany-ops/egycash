// A company-wide Fleet tool's route guard (fleet A2): the custody fund and its memos, the licence
// expenses, the fuel-sheet reconcile and the card-number repair answer only to a reader who holds
// EVERY key named here organization-wide. Anyone else — a branch, department, section or `own`
// holder — meets the 403 page at once, rather than a screen whose every read the server refuses
// (each refusal a `permissionDenied` row in the audit log). UX only: the server's
// `fleetOrgWideOnly` is the enforcement.
import { type ReactNode } from 'react';
import { ForbiddenPage } from '../../../platform/app/pages/ForbiddenPage';
import { useCanOrgWide } from '../lib/use-reader-branches';

export const RequireOrgWide = ({
  permission,
  children,
}: {
  /** One key, or several that must ALL be held organization-wide. */
  permission: string | readonly string[];
  children: ReactNode;
}): ReactNode => {
  const orgWide = useCanOrgWide();
  const keys = typeof permission === 'string' ? [permission] : permission;
  return keys.every((key) => orgWide(key)) ? children : <ForbiddenPage />;
};
