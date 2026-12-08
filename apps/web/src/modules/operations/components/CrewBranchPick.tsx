// «الفرع» on the three cash-transfer screens that pick a crew — «تعيين طاقم التسليم», the shipment
// form, «توزيع المحصنات» (docs/12-planning/atm-crew-board.md §17). The owner, 2026-12-02:
// «يتقسموا بالفرع في نفس الشغل ده».
//
// The branch is chosen EXACTLY as «لوحة التشغيلة» chooses it (§10.1): the server's context
// (`GET /operations/crew-board/context` — the branches the caller's crew grant reads, narrowed by the
// top bar) and `pickBoardBranch` — the choice when offered, else the context's default (§19: the top
// bar's branch when offered, else the caller's own, else the first listed), so the screen opens with
// a branch's crews at once and «الفرع» switches among several. The owner, 2026-12-06: «أيوه اعمل نفس
// الكلام في نقل الأموال». The choice lives in the screen (a dialog has no address; on «توزيع المحصنات»
// the day is the screen's only address state). A branch the browser sends is never a security fact:
// the server checks every read and save again.
import { useState } from 'react';
import { type Locale, type OperationsCrewContextDto } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { cn } from '../../../shared/lib/cn';
import { errorMessage } from '../../../shared/lib/errors';
import { localized } from '../../../shared/lib/format';
import { Select } from '../../../shared/ui/form';
import { Spinner } from '../../../shared/ui/Spinner';
import { useAppSelector } from '../../../store';
import { useOperationsCrewContext } from '../api/operations-queries';
import { pickBoardBranch } from '../lib/crew-branch';

/** The screen's «الفرع»: the context, the branch shown (null: none to show yet) and the choice. */
export interface CrewPickBranch {
  context: ReturnType<typeof useOperationsCrewContext>;
  branch: string | null;
  branches: OperationsCrewContextDto['branches'];
  choose: (branchId: string) => void;
}

/**
 * The branch a crew-picking screen shows. `enabled` — the reader holds `operationsCrew.view`, the
 * context's own grant; without it nothing is asked and no branch is shown.
 */
export const useCrewPickBranch = (enabled: boolean): CrewPickBranch => {
  const context = useOperationsCrewContext(enabled);
  const [chosen, setChosen] = useState<string | null>(null);
  return {
    context,
    branch: enabled ? pickBoardBranch(chosen, context.data) : null,
    branches: context.data?.branches ?? [],
    choose: setChosen,
  };
};

/**
 * The select: the offered branches in the server's order (by code), unsorted — so the server's first
 * is its first entry (§19) — each by its name in the page's language; «اختر الفرع» only while none is
 * shown (the context still out, or nothing offered); held when fewer than two are offered, so the
 * desk always sees which branch it picks from.
 */
export const CrewBranchSelect = ({
  pick,
  onChange,
  className,
  density,
}: {
  pick: CrewPickBranch;
  onChange: (branchId: string) => void;
  className?: string;
  density?: 'tight';
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <Select
      {...(density === undefined ? {} : { density })}
      data-crew-pick-branch={pick.branch ?? ''}
      aria-label={t('operations.crewPlan.branch')}
      title={t('operations.crewPlan.branch')}
      value={pick.branch ?? ''}
      disabled={pick.branches.length < 2}
      onChange={(event) => onChange(event.target.value)}
      className={className}
    >
      {pick.branch === null && <option value="">{t('operations.crewPlan.branchSelect')}</option>}
      {pick.branches.map((offered) => (
        <option key={offered.id} value={offered.id}>
          {localized(offered.name, locale)}
        </option>
      ))}
    </Select>
  );
};

/**
 * No branch shown: why, in one line — the context still answering, its refusal with «إعادة
 * المحاولة», or no branch the crew grant reads. A branch offered is always shown (§19).
 */
export const CrewBranchPrompt = ({
  pick,
  className,
}: {
  pick: CrewPickBranch;
  className?: string;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <p
      data-crew-pick-branch-prompt="true"
      className={cn('text-sm font-medium text-slate-600 dark:text-slate-300', className)}
    >
      {pick.context.isPending ? (
        <Spinner className="h-3.5 w-3.5" />
      ) : pick.context.isError ? (
        <>
          {errorMessage(pick.context.error, locale)}{' '}
          <button
            type="button"
            onClick={() => void pick.context.refetch()}
            className="font-medium underline"
          >
            {t('common.retry')}
          </button>
        </>
      ) : (
        t('operations.crewPlan.branchNone')
      )}
    </p>
  );
};

/** «تغيّر الفرع، فأُلغي اختيار الطاقم السابق…» — said under the crew boxes after a branch change cleared a pick. */
export const CrewBranchCleared = (): JSX.Element => {
  const t = useT();
  return (
    <p
      data-crew-pick-branch-cleared="true"
      className="text-sm font-medium text-amber-700 dark:text-amber-400"
    >
      {t('operations.crewBranch.cleared')}
    </p>
  );
};
