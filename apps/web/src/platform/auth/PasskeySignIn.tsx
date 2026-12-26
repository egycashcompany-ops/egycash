// Signing in with a fingerprint or face (ADR-035), shared by the staff sign-in and the gold portal's.
//
// `usePasskeySignIn` does the device work for a sign-in screen. On mount it asks the browser what
// it can do and fetches a challenge from the server BEFORE any tap — older iPhones drop the tap's
// permission across a network call, and the server's answer also says whether passkeys are
// switched on at all (no answer yet, no button yet: it is asked again until one comes). Where the
// browser supports it, the passkey is also offered in the username field's autofill. Everything is
// withdrawn when the screen goes away, a sign-in still being tried included (`signInAttempts`).
//
// THE ONE TOUCH (offline-mode design §3.4, slice S3a.4). While a fingerprint copy is on this phone
// the sign-in page passes `prf` (the copy's PRF salt, its bound credential and its account's user
// handle), and both the button and the autofill also ask for `prf.eval.first = salt`. The answer's
// PRF result is taken out before anything is posted (`passkeys.ts` `passkeyAssertion`, through
// `prf.ts` `takePrf`): the server never sees it. The callback is given it only when the answer is
// the bound credential's with that account's handle (`boundPrfFirst`), so one touch yields a
// session and the copy key; any other passkey signs in as today, its result zeroed. The copy's
// header is read after the page mounts, but the autofill is armed in the mount effect, so `prf` is
// read through a ref: the button reads it at the tap, and when it first arrives the hook re-arms
// the autofill unless its field is in use (the rule `keepFresh` follows), or at the next freshness
// check once it is not. Without `prf` (the gold portal, a phone with no copy) nothing changes.
//
// `PasskeyOffer` is the step after a password sign-in on a device that can hold a passkey: «sign in
// faster next time?». It adds the passkey with the password just typed (and the TOTP code, asking
// again if that one has expired), so the person is not sent to the Security page to retype both.
import { useEffect, useRef, useState } from 'react';
import {
  type LoginResponse,
  type MeDto,
  type PasskeyAuthenticationOptionsDto,
} from '@ecms/contracts';
import { useT } from '../localization/useT';
import { Button, Field, Input } from '../../shared/ui';
import { FingerprintIcon } from '../../shared/ui/icons';
import { toast } from '../../shared/ui/toast/toast-store';
import { ApiError } from '../../shared/lib/api-client';
import {
  listPasskeysRequest,
  passkeyAuthenticationOptionsRequest,
  passkeyRegistrationOptionsRequest,
} from './api';
import { type LoginFailure } from './login-failure';
import { passkeyFailure } from './passkey-failure';
import { resendUnanswered, useSignInAttempts, type SignInAttempt } from './sign-in-resend';
import { connectivity, isOnline } from '../offline/connectivity';
import { answerVerdict } from '../offline/prf';
import {
  NO_PASSKEY_SUPPORT,
  addPasskey,
  cancelPasskeyPrompt,
  detectPasskeySupport,
  pageMatchesRelyingParty,
  passkeyAssertion,
  passkeyOfferSuppressed,
  rememberPasskeyOffer,
  verifyPasskeyAssertion,
  type PasskeyAssertion,
  type PasskeySupport,
} from './passkeys';

/**
 * A challenge lives five minutes on the server. The button never uses one older than four (it
 * would fetch a new one between the tap and the prompt instead); the background renews both at
 * three, a full check interval and more before that, so a tap always finds a fresh one and neither
 * is ever spent on a challenge the server has already dropped.
 */
const OPTIONS_FRESH_MS = 4 * 60_000;
const RENEW_AFTER_MS = 3 * 60_000;
/** How often an open sign-in page checks whether its challenges need renewing. */
const FRESHNESS_CHECK_MS = 30_000;
/** A first question to the server out for longer than this no longer holds back another. */
const ASK_AGAIN_AFTER_MS = 10_000;

/** The field the autofill suggestion lives in. Gone (TOTP step, offer), there is nothing to arm. */
const autofillField = (): Element | null =>
  document.querySelector("input[autocomplete$='webauthn']");

/** A withdrawn or timed-out conditional request — the only device failures worth re-arming after. */
const endedQuietly = (error: unknown): boolean => {
  const { name, code } = (error ?? {}) as { name?: unknown; code?: unknown };
  return name === 'AbortError' || name === 'NotAllowedError' || code === 'ERROR_CEREMONY_ABORTED';
};

/**
 * Whether the server has said that passkeys cannot be used here: a refusal of the challenge. No
 * answer, a server fault or a rate limit says nothing of passkeys, and is asked again.
 */
export const refusesPasskeys = (error: unknown): boolean =>
  error instanceof ApiError && error.status < 500 && error.status !== 429;

type SignedIn = Extract<LoginResponse, { totpRequired: false }>;

/**
 * What the sign-in page passes while a fingerprint copy is on this phone (offline-mode design
 * §3.4): the copy's PRF salt, its bound credential (base64url) and its account's passkey user handle
 * (base64url, `prf.ts` `passkeyUserHandle`).
 */
export interface PasskeyPrf {
  salt: Uint8Array<ArrayBuffer>;
  credentialId: string;
  userHandle: string;
}

/** Overwrite a PRF result in place once it is not handed on. */
const zeroPrf = (prfFirst: ArrayBuffer | null): void => {
  if (prfFirst !== null) new Uint8Array(prfFirst).fill(0);
};

/**
 * The PRF result the callback is given: only the copy's bound credential's, with its account's
 * user handle (`prf.ts` `answerVerdict`). Any other answer's is zeroed and dropped, so a colleague's
 * passkey on a shared phone signs in as today and releases nothing.
 */
export const boundPrfFirst = (
  answer: PasskeyAssertion,
  prf: PasskeyPrf | null,
): ArrayBuffer | null => {
  const { response, prfFirst } = answer;
  if (prfFirst === null) return null;
  const bound =
    prf !== null &&
    answerVerdict(
      {
        credentialId: response.rawId,
        userHandle: response.response.userHandle ?? null,
        prfFirst: new Uint8Array(prfFirst),
      },
      prf,
      'required',
    ) === 'ok';
  if (bound) return prfFirst;
  zeroPrf(prfFirst);
  return null;
};

/** Whether two salts are the same bytes; two absent salts are not a salt. */
const sameSalt = (a: Uint8Array | undefined, b: Uint8Array | undefined): boolean =>
  a !== undefined &&
  b !== undefined &&
  a.byteLength === b.byteLength &&
  a.every((byte, at) => byte === b[at]);

/**
 * Whether the armed autofill must be armed again for a `prf` that arrived after it (§3.4): it is
 * armed, it was armed without this salt, and its field is not in use (the rule `keepFresh`
 * follows: re-arming withdraws whatever the suggestion has started).
 */
export const rearmsForPrf = ({
  armed,
  armedSalt,
  salt,
  fieldInUse,
}: {
  armed: boolean;
  armedSalt: Uint8Array | undefined;
  salt: Uint8Array | undefined;
  fieldInUse: boolean;
}): boolean => armed && salt !== undefined && !sameSalt(armedSalt, salt) && !fieldInUse;

export interface PasskeySignIn {
  /** What this browser can do — all «no» until detected AND the server said passkeys are on. */
  support: PasskeySupport;
  busy: boolean;
  /** The sign-in under way is taking long: the network is slow, or it is being tried again. */
  slow: boolean;
  signIn: () => void;
  /** The person signs in another way: the passkey's attempt under way ends, its prompt included. */
  withdraw: () => void;
}

/**
 * What one mount of the hook exposes to the button and to `prf`'s arrival: whether it is still on
 * screen, «re-arm», and «a salt arrived».
 */
interface Mount {
  alive: () => boolean;
  rearm: () => void;
  prfArrived: () => void;
}

export const usePasskeySignIn = ({
  autofill,
  prf = null,
  onStart,
  onSignedIn,
  onFailure,
}: {
  /** Offer passkeys in the username field — it must carry `autocomplete="username webauthn"`. */
  autofill: boolean;
  /** A fingerprint copy on this phone (§3.4): also ask for its PRF result. Read through a ref. */
  prf?: PasskeyPrf | null;
  /**
   * The person started a passkey sign-in, by the button or by picking one in the field: what the
   * screen said of the attempt before it no longer holds.
   */
  onStart: () => void;
  /**
   * Signed in. `prfFirst` is the copy's PRF result, only for its bound credential; the callee
   * turns it into the KEK and drops it, and it is never posted.
   */
  onSignedIn: (response: SignedIn, prfFirst: ArrayBuffer | null) => void;
  onFailure: (failure: LoginFailure) => void;
}): PasskeySignIn => {
  const [support, setSupport] = useState<PasskeySupport>(NO_PASSKEY_SUPPORT);
  const [busy, setBusy] = useState(false);
  const { begin, withdraw: withdrawAttempt, slow } = useSignInAttempts();
  const handlers = useRef({ onStart, onSignedIn, onFailure });
  handlers.current = { onStart, onSignedIn, onFailure };
  // Read at the tap and at each arm, never captured: the copy's header arrives after the mount.
  const prfInput = useRef<PasskeyPrf | null>(prf);
  prfInput.current = prf;
  const prefetched = useRef<{ options: PasskeyAuthenticationOptionsDto; at: number } | null>(null);
  // The button's prompt is open (or about to be). The autofill must not start then: starting it
  // would withdraw the person's Face ID sheet from under them.
  const modalActive = useRef(false);
  // `busy` and `modalActive` are the attempt's under way: taken with it, and let go by it alone. One
  // withdrawn ends later than the one that took its place began, and must not end that one's.
  const take = useRef((modal: boolean): SignInAttempt => {
    const attempt = begin();
    modalActive.current = modal;
    setBusy(true);
    handlers.current.onStart();
    return attempt;
  });
  const letGo = useRef((signal: AbortSignal): void => {
    if (signal.aborted) return;
    modalActive.current = false;
    setBusy(false);
  });
  // Per mount, not shared: under StrictMode the first mount's async work outlives its cleanup, and
  // a shared «mounted» flag set true again by the second mount would let it carry on.
  const mount = useRef<Mount>({
    alive: () => false,
    rearm: () => undefined,
    prfArrived: () => undefined,
  });

  useEffect(() => {
    let disposed = false;
    let detected: PasskeySupport = NO_PASSKEY_SUPPORT;
    let armedAt = 0;
    // The salt the live autofill request asked with (§3.4): a newer one re-arms it.
    let armedSalt: Uint8Array | undefined;
    let generation = 0;
    // Until both the browser and the server have said whether there is a button.
    let settled = false;
    let askedAt: number | null = null;
    const alive = (): boolean => !disposed;
    /** The suggestion's field is focused, or the window handed to the device's own prompt. */
    const fieldInUse = (field: Element): boolean =>
      document.activeElement === field || !document.hasFocus();

    /** `waiting`: somebody has just opened the page, and looks for the button. */
    const prefetch = async (waiting?: AbortSignal): Promise<'held' | 'refused' | 'noAnswer'> => {
      try {
        const options = await resendUnanswered(
          () => passkeyAuthenticationOptionsRequest(waiting),
          waiting,
        );
        if (!disposed) prefetched.current = { options, at: Date.now() };
        return 'held';
      } catch (error) {
        return refusesPasskeys(error) ? 'refused' : 'noAnswer';
      }
    };

    /** The username field's suggestion, armed with its own challenge. */
    const armAutofill = async (): Promise<void> => {
      if (disposed || modalActive.current || !autofill || !detected.autofill) return;
      if (autofillField() === null) return;
      const mine = (generation += 1);
      let options: PasskeyAuthenticationOptionsDto;
      try {
        options = await resendUnanswered(() => passkeyAuthenticationOptionsRequest());
      } catch {
        return;
      }
      // Left the page, the button was pressed, or a newer arm took over while this one fetched.
      if (disposed || modalActive.current || mine !== generation) return;
      armedAt = Date.now();
      const asked = prfInput.current;
      armedSalt = asked?.salt;
      let answer: PasskeyAssertion;
      try {
        answer = await passkeyAssertion(options, true, asked?.salt);
      } catch (error) {
        // The device side never speaks: withdrawn (a newer arm, the button, leaving the page),
        // timed out, or unsupported. Withdrawn or timed out, the freshness check re-arms it; any
        // other failure waits out the normal cadence rather than retrying every tick.
        if (mine === generation && endedQuietly(error)) armedAt = 0;
        return;
      }
      // This arm is spent whatever the server says next; if re-arming after a refusal fails (no
      // connection yet), the freshness check tries again on its next tick.
      if (mine === generation) armedAt = 0;
      // Kept only for the copy's bound credential; what is posted carries no `prf` either way.
      const prfFirst = boundPrfFirst(answer, asked);
      if (disposed) {
        zeroPrf(prfFirst);
        return;
      }
      // The person picked a passkey: from here on a refusal — a locked account, a rate limit, a
      // dropped connection — is theirs to see, and the suggestion is offered again.
      const { signal, waitOn } = take.current(false);
      try {
        const result = await waitOn(verifyPasskeyAssertion(answer.response, signal));
        if (!signal.aborted && !result.totpRequired) handlers.current.onSignedIn(result, prfFirst);
        else zeroPrf(prfFirst);
      } catch (error) {
        zeroPrf(prfFirst);
        if (signal.aborted) return;
        const failure = passkeyFailure(error, navigator.onLine);
        if (failure !== null) handlers.current.onFailure(failure);
        void armAutofill();
      } finally {
        letGo.current(signal);
      }
    };

    /**
     * Keep both challenges younger than the server's five minutes while the sign-in form is on
     * screen. Never while the person may be using the autofill suggestion — its field focused, or
     * the window handed to the device's own prompt — because re-arming withdraws whatever the
     * suggestion has started (a fingerprint sheet, a phone QR code). A challenge that does run out
     * during a long prompt is answered «expired, try again» and re-armed.
     */
    const keepFresh = (): void => {
      if (disposed || modalActive.current || (settled && !detected.webauthn)) return;
      // A tab nobody is looking at renews nothing: with a ten-minute idle sign-out, sign-in pages
      // sit open in background tabs all day, and each one renewing would be ~40 requests an hour
      // for a page nobody can tap. Coming back to the tab (`visibilitychange`, `focus`) renews.
      if (document.visibilityState === 'hidden') return;
      if (!settled) {
        void start();
        return;
      }
      const field = autofillField();
      if (field === null) return;
      const now = Date.now();
      const entry = prefetched.current;
      if (entry === null || now - entry.at > RENEW_AFTER_MS) void prefetch();
      const inUse = fieldInUse(field);
      // A salt that arrived while the field was in use (§3.4) is armed now that it is not.
      const saltArrived = rearmsForPrf({
        armed: armedAt !== 0,
        armedSalt,
        salt: prfInput.current?.salt,
        fieldInUse: inUse,
      });
      if (
        autofill &&
        detected.autofill &&
        !inUse &&
        (now - armedAt > RENEW_AFTER_MS || saltArrived)
      ) {
        void armAutofill();
      }
    };

    mount.current = {
      alive,
      rearm: () => {
        void prefetch();
        void armAutofill();
      },
      // A fingerprint copy's salt arrived after the suggestion was armed without it: armed again,
      // unless its field is in use. Not yet armed, the first arm reads the salt itself.
      prfArrived: () => {
        if (disposed || modalActive.current || !autofill || !detected.autofill) return;
        const field = autofillField();
        if (field === null) return;
        const rearm = rearmsForPrf({
          armed: armedAt !== 0,
          armedSalt,
          salt: prfInput.current?.salt,
          fieldInUse: fieldInUse(field),
        });
        if (rearm) void armAutofill();
      },
    };

    /**
     * Find out whether there is a button. Switched off, or this page not the address the server
     * accepts answers from: none, rather than one that can only fail. The server not reached says
     * neither, and a page opened as the network dropped used to go without the button for as long
     * as it stayed open: it is asked again at the next check, and when the network is back.
     */
    const start = async (waiting?: AbortSignal): Promise<void> => {
      if (disposed || settled) return;
      if (askedAt !== null && Date.now() - askedAt < ASK_AGAIN_AFTER_MS) return;
      const mine = Date.now();
      askedAt = mine;
      try {
        const found = await detectPasskeySupport();
        if (disposed) return;
        const asked = found.webauthn ? await prefetch(waiting) : 'refused';
        // A later question may have been answered while this one hung.
        if (disposed || settled || asked === 'noAnswer') return;
        settled = true;
        const entry = prefetched.current;
        if (asked === 'refused' || entry === null || !pageMatchesRelyingParty(entry.options))
          return;
        detected = found;
        setSupport(found);
        void armAutofill();
      } finally {
        if (askedAt === mine) askedAt = null;
      }
    };
    const opening = new AbortController();
    void start(opening.signal);

    const timer = window.setInterval(keepFresh, FRESHNESS_CHECK_MS);
    const stopHearing = connectivity.subscribe(() => {
      if (isOnline()) keepFresh();
    });
    // Background tabs run timers late, and a window that was elsewhere skipped its renewals:
    // coming back to it is when a stale challenge matters.
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') keepFresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', keepFresh);
    return () => {
      disposed = true;
      opening.abort();
      window.clearInterval(timer);
      stopHearing();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', keepFresh);
      cancelPasskeyPrompt();
    };
    // Once per mount: the handlers and `prf` are read through refs, so nothing here goes stale.
  }, []);

  // `prf` arrives after the mount (the copy's header is read then): the autofill armed without it
  // is armed again (§3.4). Keyed on the salt's bytes, so a new object for the same copy is no change.
  const prfKey = prf === null ? null : `${prf.credentialId}:${prf.salt.join('.')}`;
  useEffect(() => {
    if (prfKey !== null) mount.current.prfArrived();
  }, [prfKey]);

  const signIn = (): void => {
    const { alive, rearm } = mount.current;
    const { signal, waitOn } = take.current(true);
    void (async () => {
      try {
        let entry = prefetched.current;
        prefetched.current = null;
        if (entry === null || Date.now() - entry.at > OPTIONS_FRESH_MS) {
          const options = await waitOn(
            resendUnanswered(() => passkeyAuthenticationOptionsRequest(signal), signal),
          );
          entry = { options, at: Date.now() };
        }
        // Withdrawn while it waited: no prompt opens over what the person does now.
        if (signal.aborted) return;
        // With a fresh challenge there is no await between the tap and the device prompt. Starting
        // it withdraws the autofill request, which ends quietly. `prf` is read now, at the tap.
        const asked = prfInput.current;
        const answer = await passkeyAssertion(entry.options, false, asked?.salt);
        // Kept only for the copy's bound credential; what is posted carries no `prf` either way.
        const prfFirst = boundPrfFirst(answer, asked);
        let result: LoginResponse;
        try {
          result = await waitOn(verifyPasskeyAssertion(answer.response, signal));
        } catch (error) {
          zeroPrf(prfFirst);
          throw error;
        }
        if (!signal.aborted && !result.totpRequired) handlers.current.onSignedIn(result, prfFirst);
        else zeroPrf(prfFirst);
      } catch (error) {
        if (signal.aborted) return;
        const failure = passkeyFailure(error, navigator.onLine);
        if (failure !== null) handlers.current.onFailure(failure);
      } finally {
        letGo.current(signal);
        // A new challenge for the next tap, and the suggestion back in the username field.
        if (alive()) rearm();
      }
    })();
  };

  const withdraw = (): void => {
    const prompting = modalActive.current;
    withdrawAttempt();
    modalActive.current = false;
    setBusy(false);
    // The button's prompt only: the suggestion waiting in the username field stays.
    if (prompting) cancelPasskeyPrompt();
  };

  return { support, busy, slow, signIn, withdraw };
};

/** «or», then the button — rendered only once the browser and the server both said yes. */
export const PasskeySignInButton = ({
  state,
  disabled = false,
  className,
}: {
  state: PasskeySignIn;
  /** A password sign-in is under way: two sign-ins at once would each take the page in. */
  disabled?: boolean | undefined;
  className?: string;
}): JSX.Element | null => {
  const t = useT();
  if (!state.support.webauthn) return null;
  return (
    <div className={className}>
      <div className="my-5 flex items-center gap-3 text-xs text-slate-400 dark:text-slate-500">
        <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
        {t('platform.auth.passkey.or')}
        <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
      </div>
      <Button
        type="button"
        variant="secondary"
        className="w-full justify-center"
        loading={state.busy}
        disabled={disabled}
        leftIcon={<FingerprintIcon className="h-5 w-5" />}
        onClick={state.signIn}
      >
        {t('platform.auth.passkey.signIn')}
      </Button>
    </div>
  );
};

/**
 * Should the person be offered a passkey after this password sign-in? Only on a device that can
 * hold one, with passkeys switched on, when the account has none yet anywhere (somebody who already
 * signs in with a phone is not asked again at every computer), not right before the forced password
 * change, and not if they said «not now» on this browser in the last thirty days.
 */
export const shouldOfferPasskey = async (
  response: SignedIn,
  support: PasskeySupport,
): Promise<boolean> => {
  if (!support.platform || response.mustChangePassword) return false;
  if (passkeyOfferSuppressed(response.me.id)) return false;
  try {
    const { items, enabled } = await listPasskeysRequest();
    return enabled && items.length === 0;
  } catch {
    return false;
  }
};

export const PasskeyOffer = ({
  me,
  proof,
  onDone,
}: {
  me: MeDto;
  /** The password the person typed to sign in, used once to add the passkey and then dropped. */
  proof: { password: string };
  onDone: () => void;
}): JSX.Element => {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // An account with TOTP is asked for a CURRENT code here. The one typed at sign-in has usually
  // rolled over by the time «turn on» is pressed (a code lives thirty seconds, and a backup code
  // cannot confirm this at all) — resending it would only burn one of the account's TOTP attempts
  // and write a failed sign-in for somebody who made no mistake.
  const askCode = me.totpEnabled;
  const [code, setCode] = useState('');

  useEffect(() => () => cancelPasskeyPrompt(), []);

  const enable = async (): Promise<void> => {
    // The code field is showing: a malformed code is answered here, not by a validation error.
    if (askCode && !/^\d{6}$/.test(code.trim())) {
      setError(t('platform.auth.login.badCode'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const options = await passkeyRegistrationOptionsRequest({
        password: proof.password,
        ...(askCode ? { totpCode: code.trim() } : {}),
      });
      await addPasskey(options);
      rememberPasskeyOffer(me.id, 'added');
      toast.success(t('platform.auth.passkey.offer.done'));
      onDone();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'AUTH_TOTP_INVALID') {
        setError(t('platform.auth.login.badCode'));
        return;
      }
      // Already on this device: nothing to add, and nothing to offer again.
      if ((e as { code?: unknown }).code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') {
        rememberPasskeyOffer(me.id, 'added');
        onDone();
        return;
      }
      const failure = passkeyFailure(e, navigator.onLine, 'add');
      if (failure !== null) setError(t(failure.key, failure.params));
    } finally {
      setBusy(false);
    }
  };

  const later = (): void => {
    rememberPasskeyOffer(me.id, 'declined');
    onDone();
  };

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3 rounded-xl border border-brand-200 bg-brand-50 p-4 dark:border-brand-900/60 dark:bg-brand-950/40">
        <FingerprintIcon className="mt-0.5 h-8 w-8 shrink-0 text-brand-600 dark:text-brand-400" />
        <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">
          {t('platform.auth.passkey.offer.body')}
        </p>
      </div>
      {error !== null && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      {askCode && (
        <Field label={t('platform.auth.passkey.offer.totpHint')} htmlFor="passkey-offer-totp">
          <Input
            id="passkey-offer-totp"
            autoComplete="one-time-code"
            inputMode="numeric"
            dir="ltr"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </Field>
      )}
      <div className="flex flex-col gap-2">
        <Button
          type="button"
          className="w-full justify-center"
          loading={busy}
          leftIcon={<FingerprintIcon className="h-5 w-5" />}
          onClick={() => void enable()}
        >
          {t('platform.auth.passkey.offer.enable')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="w-full justify-center"
          disabled={busy}
          onClick={later}
        >
          {t('platform.auth.passkey.offer.later')}
        </Button>
      </div>
    </div>
  );
};
