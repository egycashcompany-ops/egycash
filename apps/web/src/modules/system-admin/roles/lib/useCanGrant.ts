// What the role screens may offer an administrator to put into a role, or to copy: the signed-in
// account's permissions read through `grantRule` (permission-selection.ts), the screen's copy of the
// server's `assertKeysHeld`. UX only — the server stays the authority (ADR-004).
import { useMemo } from 'react';
import { type PermissionDto } from '@ecms/contracts';
import { useAppSelector } from '../../../../store';
import { grantRule } from './permission-selection';

export const useCanGrant = (catalog: readonly PermissionDto[]): ((key: string) => boolean) => {
  const me = useAppSelector((state) => state.auth.me);
  return useMemo(() => grantRule(catalog, me?.permissions ?? {}), [catalog, me]);
};
