// The groups that cover leave — «تشمل طلبات الإجازة» (P-ORG-4 §4.7). Their officers decide the members'
// leave instead of the manager, wherever the leave module asks who that is.
//
// Registered on the leave module's own seam (`setLeaveCoverage`): attendance reads leave, so leave
// cannot read attendance. It answers from the rule the absences page asks (`settlers.ts`), over the
// groups that cover leave alone.
import { type LeaveCoverage } from '../../leave-management/leave-requests';
import { statusOfficerGroupRepository } from './group.repository';
import { loadSettlers } from './settlers.load';

/** Null when no active group covers leave: nothing more is read, and the manager decides. */
export const loadLeaveCoverage = async (): Promise<LeaveCoverage | null> => {
  const covering = await statusOfficerGroupRepository.listActive();
  if (!covering.some((group) => group.coversLeave === true)) return null;
  const { settlers, reporting } = await loadSettlers((group) => group.coversLeave === true);
  const { loginOf, employeeOfLogin, snapshot } = reporting.company;
  return {
    deciders: (employeeId) => {
      const { by, officers } = settlers.of(employeeId);
      return by === 'group' ? officers.flatMap((id) => loginOf(id) ?? []) : null;
    },
    decidedBy: (userId) => {
      const officer = employeeOfLogin(userId);
      if (officer === null) return [];
      return settlers
        .settledBy(officer)
        .flatMap(({ employeeId, by }) => (by === 'group' ? [employeeId] : []));
    },
    covered: new Set(
      snapshot.people.flatMap(({ id }) => (settlers.of(id).by === 'group' ? [id] : [])),
    ),
  };
};
