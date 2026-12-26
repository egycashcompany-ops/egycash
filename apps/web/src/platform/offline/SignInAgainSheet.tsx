// «عاد الاتصال. أكّد دخولك…» — the bottom sheet over the open copy once the network is back and the
// session is not (offline-mode design §3.8 step 2, `reconnect.signIn`). The check answered `keep`
// (an inactivity close, a stolen-cookie check, a logout elsewhere: none of them revokes the grant),
// so the copy stays open and readable, and the person is asked to confirm it is them:
//   · [`reconnect.passkey`] signs in here with the passkey (the one touch of §3.4). The copy key is
//     already in memory (the copy is open), so the session is all this touch has to give;
//   · [`reconnect.password`] goes to the sign-in page;
//   · [`reconnect.later`] closes the sheet: the open copy stays readable, and its 72 hours are not
//     renewed until a sign-in.
// A sign-in here of ANOTHER account than the copy's (a shared phone) is the account switch of §3.8:
// `switchAccount` is put to the person. Confirmed, the copy goes (`reconnect.ts` `switchAccount`:
// `confirmAccountSwitch`, its report sent at once) and only then is the new account signed in;
// cancelled, the new session is logged out (`keepCopy`: `cancelAccountSwitch`) and the copy stays
// open as it was. Whose copy it is, is `reconnect.ts` `afterSignIn`'s to say: the open copy's `me`,
// and a copy that cannot be told is put to the switch, never signed in over.
//
// It is drawn from App while `reconnect.ts` asks for it, and only while the status is `offline`:
// any session back, a lock or a wipe takes it away. With forms waiting in the send queue (S4), it
// says how many under `reconnect.signIn` (`reconnect.queue`: they are sent once the person has
// confirmed it is them), and the switch says they go with the copy (`wipe.unsentWarning`).
import { useEffect, useState } from 'react';
import { type MeDto } from '@ecms/contracts';
import { useNavigate } from 'react-router-dom';
import { useAppSelector } from '../../store';
import { Button } from '../../shared/ui/Button';
import { FingerprintIcon } from '../../shared/ui/icons';
import { usePasskeySignIn } from '../auth/PasskeySignIn';
import { SlowSignInNotice } from '../auth/SlowSignInNotice';
import { useT } from '../localization/useT';
import { reconnect, useSignInAgain } from './reconnect';
import { useQueue } from './send-queue/queue';

/** What the sheet asks: to sign in again, or, after another account's sign-in, to switch. */
export type SignInAgainStep = 'signIn' | 'switch';

/** The sheet, drawn from what it is given. */
export const SignInAgainSheetView = ({
  step,
  passkey,
  busy,
  failure,
  onPasskey,
  onPassword,
  onLater,
  onSwitch,
  onKeep,
  slow = false,
  queued = 0,
}: {
  step: SignInAgainStep;
  /** Whether a passkey sign-in is offered here (the browser and the server both said yes). */
  passkey: boolean;
  busy: boolean;
  /** Something a sign-in or the switch could not do, already worded. */
  failure: string | null;
  onPasskey: () => void;
  onPassword: () => void;
  onLater: () => void;
  onSwitch: () => void;
  onKeep: () => void;
  /** The passkey sign-in under way is taking long. */
  slow?: boolean | undefined;
  /** How many forms wait in the copy's send queue (S4). */
  queued?: number | undefined;
}): JSX.Element => {
  const t = useT();
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="offline-sign-in-again"
      data-sign-in-again={step}
      className="fixed inset-x-0 bottom-0 z-[90] border-t border-slate-200 bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-elevated dark:border-slate-700 dark:bg-slate-900"
    >
      <div className="mx-auto w-full max-w-md space-y-4">
        <p
          id="offline-sign-in-again"
          className="text-sm font-medium text-slate-800 dark:text-slate-100"
        >
          {t(
            step === 'signIn'
              ? 'platform.offline.reconnect.signIn'
              : 'platform.offline.switchAccount',
          )}
        </p>
        {queued > 0 && (
          <p data-sign-in-queued={queued} className="text-sm text-amber-800 dark:text-amber-200">
            {step === 'signIn'
              ? t('platform.offline.reconnect.queue', { count: queued })
              : t('platform.offline.wipe.unsentWarning', { count: queued })}
          </p>
        )}
        {failure !== null && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {failure}
          </p>
        )}
        {step === 'signIn' && <SlowSignInNotice slow={slow} />}
        {step === 'signIn' ? (
          <div className="flex flex-col gap-2">
            {passkey && (
              <Button
                className="w-full justify-center"
                loading={busy}
                leftIcon={<FingerprintIcon className="h-5 w-5" />}
                onClick={onPasskey}
              >
                {t('platform.offline.reconnect.passkey')}
              </Button>
            )}
            <Button
              variant={passkey ? 'secondary' : 'primary'}
              className="w-full justify-center"
              disabled={busy}
              onClick={onPassword}
            >
              {t('platform.offline.reconnect.password')}
            </Button>
            <Button variant="ghost" className="w-full justify-center" onClick={onLater}>
              {t('platform.offline.reconnect.later')}
            </Button>
          </div>
        ) : (
          <div className="flex justify-end gap-2">
            <Button variant="secondary" disabled={busy} onClick={onKeep}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" loading={busy} onClick={onSwitch}>
              {t('common.confirm')}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};

/** The open sheet: its own passkey sign-in, mounted only while it is shown. */
const OpenSheet = (): JSX.Element => {
  const t = useT();
  const navigate = useNavigate();
  // The forms waiting in the open copy's queue: its account is the one shown.
  const queue = useQueue();
  const userId = useAppSelector((state) => state.auth.me?.id ?? null);
  const queued = userId !== null && queue.userId === userId ? queue.count : 0;
  // The account another person signed in with, while the switch is put to them.
  const [other, setOther] = useState<MeDto | null>(null);
  const [switching, setSwitching] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const passkey = usePasskeySignIn({
    autofill: false,
    onStart: () => setFailure(null),
    onSignedIn: (response) => {
      setFailure(null);
      void reconnect.afterSignIn(response.me).then((outcome) => {
        if (outcome === 'otherAccount') setOther(response.me);
      });
    },
    onFailure: (found) => setFailure(t(found.key, found.params)),
  });

  const close = (): void => reconnect.sheet.set(false);

  const switchAccount = (): void => {
    if (other === null) return;
    setSwitching(true);
    // The copy is wiped before the new account is signed in (`reconnect.ts` `switchAccount`).
    void reconnect.switchAccount(other).then(() => navigate('/', { replace: true }));
  };

  const keepCopy = (): void => {
    if (other === null) return;
    setSwitching(true);
    void reconnect.keepCopy(other).then(() => {
      setOther(null);
      setSwitching(false);
    });
  };

  return (
    <SignInAgainSheetView
      step={other === null ? 'signIn' : 'switch'}
      passkey={passkey.support.webauthn}
      busy={passkey.busy || switching}
      slow={passkey.slow}
      failure={failure}
      onPasskey={passkey.signIn}
      onPassword={() => {
        close();
        navigate('/login');
      }}
      onLater={close}
      onSwitch={switchAccount}
      onKeep={keepCopy}
      queued={queued}
    />
  );
};

/** Mounted once, in App: the sheet while `reconnect.ts` asks for it and the copy is open. */
export const SignInAgainSheet = (): JSX.Element | null => {
  const asked = useSignInAgain();
  const status = useAppSelector((state) => state.auth.status);
  const shown = asked && status === 'offline';
  // A session back, a lock or a wipe answers it: it is not asked again at the next unlock.
  useEffect(() => {
    if (asked && status !== 'offline') reconnect.sheet.set(false);
  }, [asked, status]);
  return shown ? <OpenSheet /> : null;
};
