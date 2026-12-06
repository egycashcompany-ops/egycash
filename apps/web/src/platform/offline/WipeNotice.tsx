// The reason screen of a wipe the server answered (offline-mode design §3.8 step 4): why the saved
// copy is no longer on this phone. `wipe.closed` («أُغلق الدخول على هذا الهاتف…») for a grant
// revoked, unknown, or turned off with the switch; `wipe.accountStopped` for an account no longer
// active. The phone is told only these two (the reason the server records stays there).
//
// It is drawn over every route, from App, while `reconnect.ts` holds a notice, and says the reason
// once: its button goes to the sign-in page, which therefore reads no new reason, or stays where the
// page is when a session is still live (the switch turned off closes no session). When unsent forms
// went with the copy (S4), it says how many (`wipe.discarded`), never what they held: the
// sequence counts them before it wipes (`reconnect.ts` `discarded`).
import { useSyncExternalStore } from 'react';
import { type OfflineWipeReason } from '@ecms/contracts';
import { useNavigate } from 'react-router-dom';
import { useAppSelector } from '../../store';
import { BrandMark } from '../../shared/ui/BrandMark';
import { Button } from '../../shared/ui/Button';
import { useT } from '../localization/useT';
import { reconnect, useWipeNotice } from './reconnect';

const REASON_KEYS: Record<OfflineWipeReason, string> = {
  closed: 'platform.offline.wipe.closed',
  accountStopped: 'platform.offline.wipe.accountStopped',
};

/** The screen, drawn from the reason it is given. */
export const WipeNoticeView = ({
  reason,
  discarded = 0,
  onDone,
}: {
  reason: OfflineWipeReason;
  /** How many unsent forms went with the copy (S4). */
  discarded?: number | undefined;
  onDone: () => void;
}): JSX.Element => {
  const t = useT();
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="offline-wipe-notice"
      data-wipe-notice={reason}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-6 bg-slate-50 p-6 text-center dark:bg-slate-950"
    >
      <BrandMark size="sm" />
      <div className="w-full max-w-sm space-y-6">
        <p
          id="offline-wipe-notice"
          className="text-base font-medium text-slate-800 dark:text-slate-100"
        >
          {t(REASON_KEYS[reason])}
        </p>
        {discarded > 0 && (
          <p data-wipe-discarded={discarded} className="text-sm text-slate-600 dark:text-slate-300">
            {t('platform.offline.wipe.discarded', { count: discarded })}
          </p>
        )}
        <Button className="w-full justify-center" onClick={onDone}>
          {t('common.continue')}
        </Button>
      </div>
    </div>
  );
};

/** Mounted once, in App: the notice while `reconnect.ts` holds one. */
export const WipeNotice = (): JSX.Element | null => {
  const notice = useWipeNotice();
  const discarded = useSyncExternalStore(
    reconnect.discarded.subscribe,
    reconnect.discarded.get,
    reconnect.discarded.get,
  );
  const status = useAppSelector((state) => state.auth.status);
  const navigate = useNavigate();
  if (notice === null) return null;
  return (
    <WipeNoticeView
      reason={notice.reason}
      discarded={discarded}
      onDone={() => {
        reconnect.notice.set(null);
        reconnect.discarded.set(0);
        if (status !== 'signedIn') navigate('/login', { replace: true });
      }}
    />
  );
};
