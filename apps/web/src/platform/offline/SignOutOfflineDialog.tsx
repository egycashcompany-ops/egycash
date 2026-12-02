// «لا يوجد اتصال…» — asked before a deliberate sign-out made without the network on a phone whose
// copy is the signed-in account's (offline-mode design §3.8, `signOutOffline`). It is the
// platform sign-out's `confirmation` (`useSignOut.ts`), which every caller renders: the Topbar,
// «Sign out now» in the inactivity warning, and the portals (whose accounts never hold a copy, so
// it never shows there).
//
// Confirmed, everything on this phone goes now (`wipeDeviceCopy`, leaving its report), and the
// server's session is closed at the next connection (the pending sign-out, S1 item 4). Cancelled,
// nothing is done: the sign-out resolves `false`, and the inactivity guard takes its countdown back.
// The count of unsent forms (`wipe.unsentWarning`) joins it with the queue (S4).
import { Dialog } from '../../shared/ui/Dialog';
import { Button } from '../../shared/ui/Button';
import { useT } from '../localization/useT';

export const SignOutOfflineDialog = ({
  onConfirm,
  onCancel,
}: {
  onConfirm: () => void;
  onCancel: () => void;
}): JSX.Element => {
  const t = useT();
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
    </Dialog>
  );
};
