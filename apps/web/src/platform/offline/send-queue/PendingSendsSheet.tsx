// «بانتظار الإرسال» — the forms waiting on this phone (offline-mode design §3.7), in a bottom sheet
// the banner opens from `queue.chip` or `queue.unlockToSend`.
//
// It lists the items this page can read, each with the form's name, the phone's own time it was
// queued (a claim shown only to the person) and its state: `queue.waiting`, `queue.awaitingSignIn`
// (a page online with no session, or a send answered 401), `queue.refused` with the server's own
// message, `queue.forbidden`. A refused item offers `queue.editResend`, which opens its kind's form
// on its body under a new id (`editPath`), and `queue.delete`; a forbidden one offers the delete.
// Nothing is ever sent again by itself once refused.
//
// THE UNLOCK TO SEND. After a reload or a password sign-in the queue is sealed: the copy key is not
// in memory. With a live session and such items waiting, the sheet runs the copy's own unlock, the
// bound-credential `get()` of `prf.ts` (the PIN is S3b's), called inside the tap before anything is
// awaited; `copy.ts` `unwrapKey` puts the key in memory without changing the status, and the
// runner sends (`runner.ts`). The header it needs is read when the sheet opens, never after the tap.
import { useEffect, useRef, useState } from 'react';
import { type Locale } from '@ecms/contracts';
import { useNavigate } from 'react-router-dom';
import { useAppSelector, type RootState } from '../../../store';
import { formatDateTime } from '../../../shared/lib/format';
import { Button } from '../../../shared/ui/Button';
import { FingerprintIcon } from '../../../shared/ui/icons';
import { useT } from '../../localization/useT';
import { unwrapKey } from '../copy';
import { readHeader, type CopyHeader } from '../copy-store';
import { useConnectivity } from '../connectivity';
import { PrfError, unlockKek } from '../prf';
import { queueKindOf } from './kinds';
import {
  refusalText,
  removeQueuedItem,
  useQueue,
  type QueueItem,
  type QueueItemState,
} from './queue';
import { runSendQueue } from './runner';

const STATE_KEYS: Record<QueueItemState, string> = {
  waiting: 'platform.offline.queue.waiting',
  awaitingSignIn: 'platform.offline.queue.awaitingSignIn',
  refused: 'platform.offline.queue.refused',
  forbidden: 'platform.offline.queue.forbidden',
};

/**
 * What an item's state reads as on this page: one still to be sent, on a page that is online with
 * no session (the sheet's «Later», the sign-in page's copy), waits for the person to confirm it is
 * them; with a session, one that waited for the sign-in is waiting again.
 */
export const shownState = (
  state: QueueItemState,
  page: { online: boolean; signedIn: boolean },
): QueueItemState => {
  if (state === 'waiting' && page.online && !page.signedIn) return 'awaitingSignIn';
  if (state === 'awaitingSignIn' && page.signedIn) return 'waiting';
  return state;
};

/** One item, as the sheet draws it. */
export interface PendingSendRow {
  id: string;
  /** The form's name (`QueueKind.titleKey`, worded). */
  title: string;
  createdAtDevice: number;
  state: QueueItemState;
  /** The server's message, for a refused item. */
  message: string | null;
  /** Where `queue.editResend` opens it; null when its kind is not registered here. */
  editPath: string | null;
}

/** The sheet, drawn from what it is given. */
export const PendingSendsSheetView = ({
  rows,
  count,
  sealed,
  canUnlock,
  busy,
  failure,
  onUnlock,
  onEditResend,
  onDelete,
  onClose,
}: {
  rows: readonly PendingSendRow[];
  /** Every form waiting in the copy. */
  count: number;
  /** The ones this page cannot read without the unlock. */
  sealed: number;
  /** Whether the unlock to send is offered: a live session, a fingerprint copy, sealed items. */
  canUnlock: boolean;
  busy: boolean;
  failure: string | null;
  onUnlock: () => void;
  onEditResend: (row: PendingSendRow) => void;
  onDelete: (row: PendingSendRow) => void;
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="offline-pending-sends"
      data-pending-sends="true"
      className="fixed inset-x-0 bottom-0 z-[90] max-h-[80vh] overflow-y-auto border-t border-slate-200 bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-elevated dark:border-slate-700 dark:bg-slate-900"
    >
      <div className="mx-auto w-full max-w-md space-y-4">
        <h2
          id="offline-pending-sends"
          className="text-sm font-semibold text-slate-800 dark:text-slate-100"
        >
          {t('platform.offline.queue.chip', { count })}
        </h2>
        {sealed > 0 && (
          <div className="space-y-2" data-unlock-to-send="true">
            <p className="text-sm text-slate-700 dark:text-slate-200">
              {t('platform.offline.queue.unlockToSend', { count: sealed })}
            </p>
            {canUnlock && (
              <Button
                className="w-full justify-center"
                loading={busy}
                leftIcon={<FingerprintIcon className="h-5 w-5" />}
                onClick={onUnlock}
              >
                {t('platform.offline.unlock.passkey')}
              </Button>
            )}
          </div>
        )}
        {failure !== null && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {failure}
          </p>
        )}
        {rows.length > 0 && (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((row) => {
              const refused = row.state === 'refused' || row.state === 'forbidden';
              return (
                <li key={row.id} className="space-y-2 py-3" data-pending-send={row.state}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
                      {row.title}
                    </span>
                    <span dir="ltr" className="text-xs text-slate-500 dark:text-slate-400">
                      {formatDateTime(new Date(row.createdAtDevice), locale)}
                    </span>
                  </div>
                  <p
                    className={
                      refused
                        ? 'text-sm text-red-700 dark:text-red-300'
                        : 'text-sm text-amber-800 dark:text-amber-200'
                    }
                  >
                    {t(STATE_KEYS[row.state], { message: row.message ?? '' })}
                  </p>
                  {refused && (
                    <div className="flex flex-wrap gap-2">
                      {row.state === 'refused' && row.editPath !== null && (
                        <Button size="sm" onClick={() => onEditResend(row)}>
                          {t('platform.offline.queue.editResend')}
                        </Button>
                      )}
                      <Button size="sm" variant="secondary" onClick={() => onDelete(row)}>
                        {t('platform.offline.queue.delete')}
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <Button variant="ghost" className="w-full justify-center" onClick={onClose}>
          {t('common.close')}
        </Button>
      </div>
    </div>
  );
};

/** The rows of the items this page can read, worded for `locale`. */
export const pendingSendRows = (
  items: readonly QueueItem[],
  page: { online: boolean; signedIn: boolean },
  word: (key: string) => string,
  locale: Locale,
): PendingSendRow[] =>
  items.map((item) => {
    const kind = queueKindOf(item.kind);
    return {
      id: item.id,
      title: kind === null ? item.kind : word(kind.titleKey),
      createdAtDevice: item.createdAtDevice,
      state: shownState(item.state, page),
      message: item.lastError === null ? null : refusalText(item.lastError, locale),
      editPath: kind === null ? null : kind.editPath(item.id),
    };
  });

const credentialsGet = (options: CredentialRequestOptions): Promise<Credential | null> =>
  navigator.credentials.get(options);

/** The shown account, also where the store holds no session at all. */
const shownAccount = (state: RootState): string | null =>
  (state as Partial<RootState>).auth?.me?.id ?? null;

/** The sheet as the banner opens it: the queue read, the header read for the unlock. */
export const PendingSendsSheet = ({ onClose }: { onClose: () => void }): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const status = useAppSelector((state) => state.auth.status);
  const userId = useAppSelector(shownAccount);
  const online = useConnectivity() === 'online';
  const snapshot = useQueue();
  const [header, setHeader] = useState<CopyHeader | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    void readHeader().then(
      (found) => {
        if (mounted.current) setHeader(found);
      },
      () => undefined,
    );
    return () => {
      mounted.current = false;
    };
  }, []);

  const mine = userId !== null && snapshot.userId === userId;
  const signedIn = status === 'signedIn';
  const rows = mine
    ? pendingSendRows(snapshot.items, { online, signedIn }, (key) => t(key), locale)
    : [];
  const canUnlock =
    signedIn &&
    header !== null &&
    header.userId === userId &&
    header.unlockMethod === 'passkey' &&
    header.boundCredentialId !== undefined;

  const onUnlock = (): void => {
    if (header === null || busy) return;
    // The passkey's prompt is asked for here, inside the tap, before anything is awaited.
    const unlocking = unlockKek(header, credentialsGet);
    setBusy(true);
    setFailure(null);
    void unlocking
      .then(async (kek) => {
        // The key in memory, the status unchanged; then the queue goes.
        await unwrapKey(kek);
        await runSendQueue();
      })
      .then(
        () => {
          if (mounted.current) setBusy(false);
        },
        (error: unknown) => {
          if (!mounted.current) return;
          setBusy(false);
          if (error instanceof PrfError && error.failure === 'cancelled') return;
          setFailure(
            t(
              error instanceof PrfError && error.failure === 'noPrf'
                ? 'platform.offline.method.noPrf'
                : 'platform.auth.passkey.deviceFailed',
            ),
          );
        },
      );
  };

  return (
    <PendingSendsSheetView
      rows={rows}
      count={mine ? snapshot.count : 0}
      sealed={mine ? snapshot.sealed : 0}
      canUnlock={canUnlock}
      busy={busy}
      failure={failure}
      onUnlock={onUnlock}
      onEditResend={(row) => {
        if (row.editPath === null) return;
        onClose();
        navigate(row.editPath);
      }}
      onDelete={(row) => void removeQueuedItem(row.id).catch(() => undefined)}
      onClose={onClose}
    />
  );
};
