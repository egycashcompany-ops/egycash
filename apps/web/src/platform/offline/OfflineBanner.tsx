// «أنت تعمل دون اتصال» — said once, on every screen, while the page is not online
// (offline-mode design §3.8, `platform.offline.bannerPlain`).
//
// It replaces the toasts. Without a network every screen's refetch would fail on its own and say so
// in its own red toast; the query cache keeps quiet while not online (`shared/lib/query-client.ts`)
// and this strip says it instead, under the console's top bar (`AppShell`) and the phone frame's
// header (`PhoneShell`). `unreachable` and `offline` read the same here: either way the screen
// shows what it last fetched, and nothing new can be sent.
//
// Before any saved copy exists (S1) it says only that much. It takes the time of the last update
// once there is a copy to date (S3a, `platform.offline.banner`).
import { useT } from '../localization/useT';
import { cn } from '../../shared/lib/cn';
import { WifiOffIcon } from '../../shared/ui/icons';
import { useConnectivity, type Connectivity } from './connectivity';

/** The strip, drawn from the state it is given: nothing while online. */
export const OfflineBannerView = ({
  state,
  className,
}: {
  state: Connectivity;
  className?: string | undefined;
}): JSX.Element | null => {
  const t = useT();
  if (state === 'online') return null;
  return (
    <div
      role="status"
      data-offline-banner={state}
      className={cn(
        'flex items-center justify-center gap-2 bg-amber-50 px-4 py-1.5 text-center text-sm font-medium text-amber-900 dark:bg-amber-950/60 dark:text-amber-100',
        className,
      )}
    >
      <WifiOffIcon className="h-4 w-4 shrink-0" />
      <span>{t('platform.offline.bannerPlain')}</span>
    </div>
  );
};

/** The strip as the shells mount it: it follows the page's connectivity. */
export const OfflineBanner = ({
  className,
}: {
  className?: string | undefined;
}): JSX.Element | null => {
  const state = useConnectivity();
  return <OfflineBannerView state={state} className={className} />;
};
