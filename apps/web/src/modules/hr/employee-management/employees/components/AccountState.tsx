// An employee's login in a table cell, for the two lists that print it: the employees list and
// «الحسابات والبصمة». Whether there is one, and whether it was activated.
import { type EmployeeAccountDto } from '@ecms/contracts';
import { StatusBadge } from '../../../../../shared/ui/Badge';
import { useT } from '../../../../../platform/localization/useT';

/** Is there a login. */
export const AccountBadge = ({ account }: { account: EmployeeAccountDto }): JSX.Element => {
  const t = useT();
  return (
    <span className="whitespace-nowrap">
      {account.state === 'noAccount' ? (
        <StatusBadge tone="neutral" label={t('employees.accountState.noAccount')} />
      ) : (
        <StatusBadge tone="success" label={t('employees.accountState.hasAccount')} />
      )}
    </span>
  );
};

/** Whether the login was activated, and under it why somebody cannot sign in with it. */
export const AccountActivation = ({ account }: { account: EmployeeAccountDto }): JSX.Element => {
  const t = useT();
  const { state, accountStatus } = account;
  return (
    <div className="min-w-0 text-sm">
      <span className="whitespace-nowrap">
        {state === 'activated' ? (
          // Green only for a login that opens: a suspended one was activated, and is shut.
          <StatusBadge
            tone={accountStatus === 'locked' ? 'neutral' : 'success'}
            label={t('employees.account.status.activated')}
          />
        ) : (
          <StatusBadge tone="warning" label={t('employees.accountState.notActivated')} />
        )}
      </span>
      {accountStatus !== null && accountStatus !== 'activated' && (
        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          {/* The words their HR file uses for it. */}
          {t(`employees.account.status.${accountStatus}`)}
        </div>
      )}
    </div>
  );
};
