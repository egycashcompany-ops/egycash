// The branch a gold row belongs to, as « - <branch>» after its identifier.
//
// It exists because the vault is a multi-branch operation and a receipt number on its own does not
// say which building it happened in. The name comes from the ECMS organization branch the document
// carries (integration 3) — the module has no branch list of its own to disagree with.
//
// WHO SEES IT is the old system's rule (`BranchTag.jsx`): a super admin looking at ALL branches, and
// nobody else. A branch clerk's every row is in his own branch, and a super admin narrowed to one
// branch has just said which one — for either, the same name repeated down every row is noise, not
// information. The two halves map onto what ECMS already knows: «super admin» is the account's
// `isPrivileged` (a protected system role), and «all branches» is the command bar's switcher with
// no branch chosen — the narrowing every request carries, which a change of reloads the page.
import { useAppSelector } from '../../../store';
import { getActiveBranch } from '../../../shared/lib/api-client';

export const BranchTag = ({ name }: { name: string | null }): JSX.Element | null => {
  const privileged = useAppSelector((state) => state.auth.me?.isPrivileged ?? false);
  if (!privileged || getActiveBranch() !== null) return null;
  if (name === null || name === '') return null;
  return (
    <span className="whitespace-nowrap text-xs font-normal text-brand-300/70">
      {' - '}
      {name}
    </span>
  );
};
