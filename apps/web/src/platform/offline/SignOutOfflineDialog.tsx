// The question a deliberate sign-out asks before it deletes this phone's copy (offline-mode design
// §3.8). It is the platform sign-out's `confirmation` (`useSignOut.ts`), which every caller renders:
// the Topbar, «Sign out now» in the inactivity warning, and the portals (whose accounts never hold a
// copy, so it never shows there). It asks one of two questions, and says which (`variant`):
//   · `offline`, «لا يوجد اتصال…» (`signOutOffline`): the sign-out is made without the network on a
//     phone whose copy is the signed-in account's. Confirmed, everything on this phone goes now
//     (`wipeDeviceCopy`, leaving its report), and the server's session is closed at the next
//     connection (the pending sign-out, S1 item 4). With forms waiting in the send queue (S4), it
//     says first that they go with the copy (`wipe.unsentWarning`, with their count read from the
//     plain header as it opens): they cannot be sent without the network, and the copy is deleted
//     now.
//   · `unsent` (`signOutUnsent`, the owner's decision of 2026-12-06, «أيوه، حذّر قبل المسح»): the
//     sign-out is made online, and that copy still holds forms in its send queue (the header's
//     `queueCount`: every form there, whatever its state, such as sealed ones awaiting
//     `queue.unlockToSend` and refused ones not yet edited). It never says there is no connection.
//     Confirmed, the session ends and the copy goes, those forms with it. It says the copy goes,
//     and `wipe.unsentWarning` that those forms go with it, with the count the sign-out read from
//     the header and decided on (`unsent`), never read again here.
// Cancelled, nothing is done: the sign-out resolves `false`. Opened from the inactivity warning's
// «Sign out now», the guard's countdown runs on beneath it, with no warning put up over it, and
// with nobody answering by the end of the window the guard takes it down unanswered, as a cancel
// (`IdleSessionGuard.tsx`).
import { Dialog } from '../../shared/ui/Dialog';
import { Button } from '../../shared/ui/Button';
import { useAppSelector } from '../../store';
import { useT } from '../localization/useT';
import { useUnsentCount } from './send-queue/queue';

/**
 * Which question the sign-out asks. `offline` (the default): the count of unsent forms is read from
 * the copy's header as the dialog opens, unless given. `unsent`: the count is the one the sign-out
 * read and asked on, and it is always given.
 */
export type SignOutQuestion =
  { variant?: 'offline'; unsent?: number | undefined } | { variant: 'unsent'; unsent: number };

export const SignOutOfflineDialog = (
  props: SignOutQuestion & { onConfirm: () => void; onCancel: () => void },
): JSX.Element => {
  const { onConfirm, onCancel, unsent } = props;
  const t = useT();
  // The signed-in account's copy only: it is the one this sign-out deletes.
  const userId = useAppSelector((state) => state.auth.me?.id ?? null);
  const read = useUnsentCount(userId, unsent === undefined);
  const waiting = unsent ?? read;
  const variant = props.variant ?? 'offline';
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
      <p data-sign-out-question={variant} className="text-sm text-[var(--color-text-muted)]">
        {variant === 'unsent'
          ? t('platform.offline.signOutUnsent')
          : t('platform.offline.signOutOffline')}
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
