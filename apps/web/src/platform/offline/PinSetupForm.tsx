// The PIN's form (offline-mode design §3.3 step 3, slice S3b): turning offline use on with a PIN,
// in the welcome page's card and the Security page's section, where the fingerprint path is
// unavailable (`enrol.ts` `enrolOffer`'s `offerPin`, or after a passkey that gave no PRF result).
//
// It asks for:
//   · the PIN (`pin.choose`), and again (`pin.confirm`), in `PinPad`: six digits, folded to ASCII
//     as typed, never a password field;
//   · the current password (`platform.auth.gate.current`, `autoComplete="current-password"`), and
//     the TOTP code where the account has TOTP (`me.totpEnabled`): the server's step-up for a PIN
//     grant (§3.11), as adding a passkey asks (`pin.stepUp`). Otherwise anyone holding an unattended
//     phone with a live session could set a PIN of their own on the owner's copy.
// Two PINs that differ are refused here (`pin.mismatch`), and both are typed again; nothing is
// sent. A PIN too easy to guess is refused by the enrolment before anything else runs
// (`enrol.ts` `enrolThisPhoneWithPin`, `pin.ts` `pinWeakness`, worded `pin.weak` by the screen),
// and both are typed again: it is judged on the employee code and the birth date of the person's
// own summary (`home-api.ts`, which the welcome page has read already), and on the patterns alone
// when there is none. The step-up's refusals are worded as the sign-in words them
// (`use-offline-phone.ts` `enrolNotice`).
//
// The phone's cost is measured once per page (`pin.ts` `pinIterations`): it starts when this form
// is shown, and the enrolment awaits it, so a mistyped password does not measure again. The PIN's
// key is made ahead too (`enrol.ts` `preparePinKey`, `pinToPrepare`): once the two PINs agree and
// are not easy to guess, while the password and the code are typed. Its derivation takes about a
// second by design, and the server takes a TOTP code only within its own 30-second step, so the
// code typed last goes out as soon as the form is sent, as at the sign-in page, rather than a
// second or more later. While the enrolment runs, `pin.settingUp`: it takes a few seconds.
//
// The PIN and the password are held in this form's state only while it is shown, and sent only in
// the enrolment (`pinEnrolInput`): the password in the grant's request, the PIN nowhere (it becomes
// the KEK, non-extractable, held with the form and dropped with it, or once a copy is made with it).
//
// NO PASSWORD MANAGER TAKES THE PIN FOR A USERNAME. A login form's username, for Chrome and iOS
// AutoFill, is the field marked `autocomplete="username"`, or else the last text field before the
// password: here, the PIN typed again (and Chrome does not honour `autocomplete="off"` there). So a
// hidden, read-only field before the password carries the account's own sign-in name
// (`autoComplete="username"`, `data-pin-username`), never typed, never disabled and never sent: a
// "save password?" prompt then names the account, never the six digits, and nothing is filled into
// the PIN's fields.
//
// `PinOfferView` is the PIN's part of the card and the section: [`method.pin`], which opens this
// form; or, after a passkey that gave no PRF result, `method.noPrf` and `method.noPrfPin`, with the
// form shown at once.
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../../shared/ui/Button';
import { Field, Form, FormActions, Input } from '../../shared/ui/form';
import { LockIcon } from '../../shared/ui/icons';
import { PasswordInput } from '../../shared/ui/PasswordInput';
import { useMyEmployeeSummary } from '../home/home-api';
import { useT } from '../localization/useT';
import { preparePinKey, type EnrolOutcome, type PinEnrolInput, type PreparedPinKey } from './enrol';
import { isPin, normalizePin, pinIterations, pinWeakness, type PinFacts } from './pin';
import { PinPad } from './PinPad';

/** What the form refuses by itself, before anything is sent. */
export type PinFormProblem = 'mismatch';

/** Whether the form can be sent: both PINs six digits, the password, and the code where asked. */
export const pinFormReady = (fields: {
  pin: string;
  again: string;
  password: string;
  code: string;
  totpEnabled: boolean;
}): boolean =>
  isPin(normalizePin(fields.pin)) &&
  isPin(normalizePin(fields.again)) &&
  fields.password !== '' &&
  (!fields.totpEnabled || fields.code.trim() !== '');

/**
 * The PIN whose key is made ahead (`enrol.ts` `preparePinKey`), folded: once both PINs are six
 * digits, the same, and not easy to guess; null otherwise (nothing is made for a PIN the enrolment
 * would refuse).
 */
export const pinToPrepare = (
  fields: { pin: string; again: string },
  facts: PinFacts,
): string | null => {
  const chosen = normalizePin(fields.pin);
  return isPin(chosen) &&
    chosen === normalizePin(fields.again) &&
    pinWeakness(chosen, facts) === null
    ? chosen
    : null;
};

/** A PIN's key made ahead, with the PIN it was made for. */
export interface PinMadeAhead {
  pin: string;
  key: Promise<PreparedPinKey>;
}

/**
 * What the form sends to the enrolment (`use-offline-phone.ts` `enablePin`): the PIN folded to
 * ASCII, the password as typed, the TOTP code only where the account has TOTP, the person's facts
 * for the weak-PIN check, and the key made ahead when it was made for this PIN.
 */
export const pinEnrolInput = (
  fields: { pin: string; password: string; code: string; totpEnabled: boolean },
  facts: PinFacts,
  ahead: PinMadeAhead | null = null,
): PinEnrolInput => {
  const pin = normalizePin(fields.pin);
  return {
    pin,
    password: fields.password,
    ...(fields.totpEnabled ? { totpCode: fields.code } : {}),
    facts,
    ...(ahead !== null && ahead.pin === pin ? { prepared: ahead.key } : {}),
  };
};

/** The form, drawn from what it is given. */
export const PinSetupFormView = ({
  username,
  totpEnabled,
  pin,
  again,
  password,
  code,
  problem,
  busy,
  onPin,
  onAgain,
  onPassword,
  onCode,
  onSubmit,
  onCancel,
}: {
  /** The account's sign-in name, for the password managers only (see the top of this file). */
  username: string;
  /** The account has TOTP (`me.totpEnabled`): its code is asked for too. */
  totpEnabled: boolean;
  pin: string;
  again: string;
  password: string;
  code: string;
  problem: PinFormProblem | null;
  /** The enrolment is under way (`pin.settingUp`). */
  busy: boolean;
  onPin: (value: string) => void;
  onAgain: (value: string) => void;
  onPassword: (value: string) => void;
  onCode: (value: string) => void;
  onSubmit: () => void;
  onCancel?: (() => void) | undefined;
}): JSX.Element => {
  const t = useT();
  const id = useId();
  const ready = pinFormReady({ pin, again, password, code, totpEnabled });
  return (
    <Form onSubmit={onSubmit}>
      <div data-pin-setup="true" className="space-y-4">
        <Field label={t('platform.offline.pin.choose')} htmlFor={`${id}-pin`}>
          <PinPad id={`${id}-pin`} value={pin} onChange={onPin} busy={busy} />
        </Field>
        <Field label={t('platform.offline.pin.confirm')} htmlFor={`${id}-again`}>
          <PinPad id={`${id}-again`} value={again} onChange={onAgain} busy={busy} />
        </Field>
        {problem === 'mismatch' && (
          <p
            role="alert"
            data-pin-problem="mismatch"
            className="text-sm text-red-700 dark:text-red-300"
          >
            {t('platform.offline.pin.mismatch')}
          </p>
        )}
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {t('platform.offline.pin.stepUp')}
        </p>
        <input
          type="text"
          name="username"
          autoComplete="username"
          data-pin-username="true"
          value={username}
          readOnly
          hidden
          tabIndex={-1}
        />
        <Field label={t('platform.auth.gate.current')} htmlFor={`${id}-password`}>
          <PasswordInput
            id={`${id}-password`}
            autoComplete="current-password"
            required
            disabled={busy}
            value={password}
            onChange={(event) => onPassword(event.currentTarget.value)}
          />
        </Field>
        {totpEnabled && (
          <Field label={t('platform.auth.login.totpCode')} htmlFor={`${id}-totp`}>
            <Input
              id={`${id}-totp`}
              data-pin-totp="true"
              autoComplete="one-time-code"
              inputMode="numeric"
              dir="ltr"
              required
              disabled={busy}
              value={code}
              onChange={(event) => onCode(event.currentTarget.value)}
            />
          </Field>
        )}
        {busy && (
          <p
            role="status"
            data-pin-setting-up="true"
            className="text-sm text-slate-600 dark:text-slate-300"
          >
            {t('platform.offline.pin.settingUp')}
          </p>
        )}
      </div>
      <FormActions>
        {onCancel !== undefined && (
          <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        )}
        <Button type="submit" loading={busy} disabled={!ready}>
          {t('platform.offline.pin.submit')}
        </Button>
      </FormActions>
    </Form>
  );
};

/** The person's facts the weak-PIN check reads, from their own summary; none where there is none. */
const usePinFacts = (): PinFacts => {
  const summary = useMyEmployeeSummary();
  return {
    employeeCode: summary.data?.code ?? null,
    birthDate: summary.data?.birthDate ?? null,
  };
};

/**
 * The form with its own state. `onSubmit` is the enrolment (`use-offline-phone.ts` `enablePin`); its
 * outcome tells the form to clear the PINs it refused as easy to guess. Null when it did not run.
 */
export const PinSetupForm = ({
  username,
  totpEnabled,
  busy,
  onSubmit,
  onCancel,
}: {
  /** The account's sign-in name, for the password managers only. */
  username: string;
  totpEnabled: boolean;
  busy: boolean;
  onSubmit: (input: PinEnrolInput) => Promise<EnrolOutcome | null>;
  onCancel?: (() => void) | undefined;
}): JSX.Element => {
  const facts = usePinFacts();
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<PinFormProblem | null>(null);
  const mounted = useRef(true);
  /** The PIN's key made ahead, for the PIN the two fields last agreed on. */
  const madeAhead = useRef<PinMadeAhead | null>(null);

  useEffect(() => {
    mounted.current = true;
    // The phone's cost, measured once per page, while the person types; awaited by the enrolment.
    void pinIterations();
    return () => {
      mounted.current = false;
      madeAhead.current = null;
    };
  }, []);

  // The PIN's key, made ahead once the two PINs agree, while the password and the code are typed:
  // the enrolment then sends the code as soon as the form is sent.
  const ahead = pinToPrepare({ pin, again }, facts);
  useEffect(() => {
    if (ahead === null || madeAhead.current?.pin === ahead) return;
    const key = preparePinKey(ahead);
    // A key that could not be made is made again by the enrolment, which says why it failed.
    void key.catch(() => undefined);
    madeAhead.current = { pin: ahead, key };
  }, [ahead]);

  const submit = (): void => {
    if (busy || !pinFormReady({ pin, again, password, code, totpEnabled })) return;
    const chosen = normalizePin(pin);
    if (chosen !== normalizePin(again)) {
      setProblem('mismatch');
      setPin('');
      setAgain('');
      return;
    }
    setProblem(null);
    void onSubmit(
      pinEnrolInput({ pin: chosen, password, code, totpEnabled }, facts, madeAhead.current),
    ).then((outcome) => {
      // A copy is made with its salt: the key made ahead is never used for another.
      if (outcome?.kind === 'enabled') madeAhead.current = null;
      // Easy to guess: another is chosen, typed twice again.
      if (mounted.current && outcome?.kind === 'weakPin') {
        setPin('');
        setAgain('');
      }
    });
  };

  return (
    <PinSetupFormView
      username={username}
      totpEnabled={totpEnabled}
      pin={pin}
      again={again}
      password={password}
      code={code}
      problem={problem}
      busy={busy}
      onPin={setPin}
      onAgain={setAgain}
      onPassword={setPassword}
      onCode={setCode}
      onSubmit={submit}
      onCancel={onCancel}
    />
  );
};

/** The PIN's part of the card and the section: the fallback, the form, and what it sends. */
export interface PinOffer {
  /** A passkey that gave no PRF result answered: `method.noPrf`, `method.noPrfPin`, the form. */
  fallback: boolean;
  /** The form is shown ([`method.pin`] was tapped, or `fallback`). */
  open: boolean;
  /** The account has TOTP (`me.totpEnabled`): the form asks for its code too. */
  totpEnabled: boolean;
  /** The account's sign-in name (`me.email`, else `me.username`), for the password managers. */
  username: string;
  onOpen: (open: boolean) => void;
  onSubmit: (input: PinEnrolInput) => Promise<EnrolOutcome | null>;
}

/** No PIN offered: the views' default. */
export const NO_PIN: PinOffer = {
  fallback: false,
  open: false,
  totpEnabled: false,
  username: '',
  onOpen: () => undefined,
  onSubmit: () => Promise.resolve(null),
};

/**
 * The PIN's offer, in the card and the section: after a passkey that gave no PRF result, why the
 * fingerprint cannot be used and that the PIN can (`method.noPrf`, `method.noPrfPin`); then the
 * form, or [`method.pin`] to open it.
 */
export const PinOfferView = ({
  pin,
  busy,
  size = 'md',
}: {
  pin: PinOffer;
  busy: boolean;
  size?: 'sm' | 'md';
}): JSX.Element => {
  const t = useT();
  return (
    <div className="space-y-3" data-pin-offer={pin.fallback ? 'fallback' : 'offer'}>
      {pin.fallback && (
        <div role="status" className="space-y-1 text-sm text-amber-800 dark:text-amber-200">
          <p>{t('platform.offline.method.noPrf')}</p>
          <p>{t('platform.offline.method.noPrfPin')}</p>
        </div>
      )}
      {pin.open || pin.fallback ? (
        <PinSetupForm
          username={pin.username}
          totpEnabled={pin.totpEnabled}
          busy={busy}
          onSubmit={pin.onSubmit}
          onCancel={pin.fallback ? undefined : () => pin.onOpen(false)}
        />
      ) : (
        <Button
          type="button"
          size={size}
          className="justify-center"
          disabled={busy}
          leftIcon={<LockIcon className={size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'} />}
          onClick={() => pin.onOpen(true)}
        >
          {t('platform.offline.method.pin')}
        </Button>
      )}
    </div>
  );
};
