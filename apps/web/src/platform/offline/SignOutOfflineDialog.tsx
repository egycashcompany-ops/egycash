// «لا يوجد اتصال…» — asked before a deliberate sign-out made without the network on a phone whose
// copy is the signed-in account's (offline-mode design §3.8, `signOutOffline`). It is the
// platform sign-out's `confirmation` (`useSignOut.ts`), which every caller renders: the Topbar,
// «Sign out now» in the inactivity warning, and the portals (whose accounts never hold a copy, so
// it never shows there).
//
// Confirmed, everything on this phone goes now (`wipeDeviceCopy`, leaving its report), and the
// server's session is closed at the next connection (the pending sign-out, S1 item 4). Cancelled,
// nothing is done: the sign-out resolves `false`, and the inactivity guard takes its countdown back.
// With forms waiting in the send queue (S4), it says first that they go with the copy
// (`wipe.unsentWarning`, with their count read from the plain header as it opens): they cannot be
// sent without the network, and the copy is deleted now.
import { Dialog } from '../../shared/ui/Dialog';
import { Button } from '../../shared/ui/Button';
import { useAppSelector } from '../../store';
import { useT } from '../localization/useT';
import { useUnsentCount } from './send-queue/queue';

export const SignOutOfflineDialog = ({
  onConfirm,
  onCancel,
  unsent,
}: {
  onConfirm: () => void;
  onCancel: () => void;
  /** How many unsent forms the wipe deletes with the copy (S4); read from its header when not given. */
  unsent?: number | undefined;
}): JSX.Element => {
  const t = useT();
  // The signed-in account's copy only: it is the one this sign-out deletes.
  const userId = useAppSelector((state) => state.auth.me?.id ?? null);
  const read = useUnsentCount(userId, unsent === undefined);
  const waiting = unsent ?? read;
  return (
    <Dialog
      open
      // A sign-out that deletes the copy is answered by a button, never by a stray click.
      dismissOnOutsideClick={false}
      onClose={onCancel}
      size="sm"
      title={t('platform.shell.signOut')}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" onClick={onConfirm} data-sign-out-offline="confirm">
            {t('platform.shell.signOut')}
          </Button>
        </div>
      }
    >
      <p className="text-sm text-[var(--color-text-muted)]">
        {t('platform.offline.signOutOffline')}
      </p>
      {waiting > 0 && (
        <p
          data-unsent-warning={waiting}
          className="mt-2 text-sm font-medium text-red-700 dark:text-red-300"
        >
          {t('platform.offline.wipe.unsentWarning', { count: waiting })}
        </p>
      )}
    </Dialog>
  );
};
