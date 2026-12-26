// «الاتصال بطيء أو متقطع. تستمر المحاولة تلقائيًا…» over the form while a sign-in waits on the network
// (`sign-in-resend.ts`), so nobody taps again or leaves a page that is still trying. The failure, if
// it comes to one, takes its place.
import { useT } from '../localization/useT';
import { Spinner } from '../../shared/ui/Spinner';
import { cn } from '../../shared/lib/cn';

export const SlowSignInNotice = ({
  slow,
  className,
}: {
  /** The attempt under way on this screen is taking long. */
  slow: boolean;
  className?: string | undefined;
}): JSX.Element | null => {
  const t = useT();
  if (!slow) return null;
  return (
    <div
      role="status"
      data-slow-sign-in="true"
      className={cn(
        'flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100',
        className,
      )}
    >
      <Spinner className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{t('platform.auth.login.slow')}</span>
    </div>
  );
};
