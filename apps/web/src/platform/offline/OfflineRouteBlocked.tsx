// «هذه الصفحة تحتاج إلى اتصال بالإنترنت» — what a protected route that does not open from the copy
// shows while the copy is open (offline-mode design §3.6, `pageNeedsConnection`).
//
// Only the registered offline routes open from the copy (the platform's `/`, and HR's
// `/attendance`, `/attendance/me`, `/leave` and `/employees/me`); every other one is drawn as this,
// never a spinner and never a reload: its data was never saved on the phone, and a load without a
// network ends on the sign-in page. It offers the way home, in place (the router, never a load),
// and the lock, since the banner that carries it belongs to the shell this screen replaces.
import { useNavigate } from 'react-router-dom';
import { Button } from '../../shared/ui/Button';
import { LockIcon, WifiOffIcon } from '../../shared/ui/icons';
import { useT } from '../localization/useT';
import { lockNow } from './offline-lock';

/** The screen, drawn from the two actions it is given. */
export const OfflineRouteBlockedView = ({
  onHome,
  onLockNow,
}: {
  onHome: () => void;
  onLockNow: () => void;
}): JSX.Element => {
  const t = useT();
  return (
    <div
      data-offline-route-blocked="true"
      className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center dark:bg-slate-950"
    >
      <WifiOffIcon className="h-8 w-8 text-slate-400 dark:text-slate-500" />
      <div className="max-w-md">
        <h1 className="text-lg font-semibold text-slate-800 dark:text-slate-100">
          {t('platform.offline.pageNeedsConnection')}
        </h1>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          {t('platform.offline.bannerPlain')}
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-3">
        <Button onClick={onHome}>{t('common.backHome')}</Button>
        <Button variant="secondary" leftIcon={<LockIcon className="h-4 w-4" />} onClick={onLockNow}>
          {t('platform.offline.lockNow')}
        </Button>
      </div>
    </div>
  );
};

/** The screen as `RequireAuth` draws it. */
export const OfflineRouteBlocked = (): JSX.Element => {
  const navigate = useNavigate();
  return (
    <OfflineRouteBlockedView
      onHome={() => navigate('/')}
      onLockNow={() => void lockNow().catch(() => undefined)}
    />
  );
};
