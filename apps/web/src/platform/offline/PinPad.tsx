// The PIN's field (offline-mode design §3.3, §3.4, §3.7, slice S3b): six digits, and the unlock that
// types them on the unlock screen (`UnlockScreen.tsx`) and in `PendingSendsSheet`.
//
// ONE DIGITS FIELD, NEVER A PASSWORD FIELD. It is `type="text"` with the numeric keyboard
// (`inputMode="numeric"`), left to right in both languages, at most six characters, with the
// browser's suggestions, corrections and spelling off, and the digits drawn as dots
// (`-webkit-text-security: disc`). It is never `type="password"`: a password manager would then
// offer to save the PIN, or to put it in place of the account's password.
//
// What is typed is folded to ASCII digits as it is typed (`pin.ts` `normalizePin`, the owner's
// decision of 2026-12-06), so a phone in Arabic (`٠-٩`) gives the same PIN, and anything else is
// dropped. The sixth digit submits (`onComplete`), as the button does.
//
// THE UNLOCK (`PinUnlockFields`) is drawn from where the tries stand (`pin.ts` `pinGate`, from the
// header): after a wrong PIN `unlock.wrongPin` with the tries left; while the wait after the 3rd
// runs, `pin.wait`, with the field and its button disabled until it ends; when one try is left,
// `unlock.lastTry` with the count of unsent forms the 5th would delete, also before any try (four
// already failed). With five tries already counted (`spent`: a 5th cut short, even a right one),
// `unlock.spent` alone: the next try deletes the copy and those forms whatever code is typed, so
// «a wrong code» (`unlock.lastTry`) would not hold. The counting, the wait and the wipe are
// `pin.ts`'s.
import { type ChangeEvent } from 'react';
import { Button } from '../../shared/ui/Button';
import { Input } from '../../shared/ui/form';
import { useT } from '../localization/useT';
import { type CopyHeader } from './copy-store';
import { PIN_ATTEMPTS, PIN_LENGTH, isPin, normalizePin, type PinGate, type PinUnlock } from './pin';

/** The PIN field. */
export const PinPad = ({
  id,
  value,
  onChange,
  onComplete,
  disabled = false,
  busy = false,
}: {
  id: string;
  /** What is typed so far, already folded: at most six ASCII digits. */
  value: string;
  onChange: (value: string) => void;
  /** Called with the six digits once the sixth is typed. */
  onComplete?: ((pin: string) => void) | undefined;
  disabled?: boolean;
  /** A try is under way: nothing can be typed until it answers. */
  busy?: boolean;
}): JSX.Element => (
  <Input
    id={id}
    data-pin-pad="true"
    type="text"
    inputMode="numeric"
    dir="ltr"
    maxLength={PIN_LENGTH}
    autoComplete="off"
    autoCorrect="off"
    autoCapitalize="off"
    spellCheck={false}
    enterKeyHint="done"
    disabled={disabled || busy}
    aria-busy={busy}
    value={value}
    className="text-center text-lg tracking-[0.5em] [-webkit-text-security:disc]"
    onChange={(event: ChangeEvent<HTMLInputElement>) => {
      const next = normalizePin(event.currentTarget.value).slice(0, PIN_LENGTH);
      onChange(next);
      if (next.length === PIN_LENGTH && value.length < PIN_LENGTH) onComplete?.(next);
    }}
  />
);

/** One line of what a PIN unlock says, with its values. */
export interface PinLine {
  kind: 'wrongPin' | 'wait' | 'lastTry' | 'spent';
  key: string;
  params?: Record<string, number>;
}

/**
 * What a PIN unlock says, from where the tries stand (`gate`): `unlock.wrongPin` with the tries
 * left after a wrong PIN (`wrong`); then `pin.wait` while the wait runs, or `unlock.lastTry` with
 * `count`, the unsent forms the copy holds, when one try is left. Tries spent: `unlock.spent`, with
 * `count`, alone (the next try deletes the copy, even with the right code).
 */
export const pinTryLines = (gate: PinGate, wrong: boolean, count: number): PinLine[] => {
  if (gate.kind === 'spent') {
    return [{ kind: 'spent', key: 'platform.offline.unlock.spent', params: { count } }];
  }
  const lines: PinLine[] = [];
  if (wrong) {
    lines.push({
      kind: 'wrongPin',
      key: 'platform.offline.unlock.wrongPin',
      params: { left: gate.left },
    });
  }
  if (gate.kind === 'wait') lines.push({ kind: 'wait', key: 'platform.offline.pin.wait' });
  else if (gate.lastTry) {
    lines.push({ kind: 'lastTry', key: 'platform.offline.unlock.lastTry', params: { count } });
  }
  return lines;
};

/** The PIN unlock: what the tries say, `unlock.pin`, the field and [`unlock.pinAction`]. */
export const PinUnlockFields = ({
  id,
  value,
  gate,
  wrong,
  count,
  busy,
  onChange,
  onSubmit,
}: {
  id: string;
  value: string;
  /** Where the tries stand (`pin.ts` `pinGate`, from the header). */
  gate: PinGate;
  /** The last try was a wrong PIN. */
  wrong: boolean;
  /** The unsent forms the copy holds, which the 5th wrong PIN (or a spent count) deletes with it. */
  count: number;
  busy: boolean;
  onChange: (value: string) => void;
  onSubmit: (pin: string) => void;
}): JSX.Element => {
  const t = useT();
  const lines = pinTryLines(gate, wrong, count);
  const waiting = gate.kind === 'wait';
  return (
    <div className="space-y-3" data-pin-unlock={gate.kind}>
      {lines.length > 0 && (
        <div
          role="alert"
          className="space-y-1 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-100"
        >
          {lines.map((line) => (
            <p key={line.kind} data-pin-notice={line.kind}>
              {t(line.key, line.params)}
            </p>
          ))}
        </div>
      )}
      <label htmlFor={id} className="block text-sm font-medium text-slate-700 dark:text-slate-200">
        {t('platform.offline.unlock.pin')}
      </label>
      <PinPad
        id={id}
        value={value}
        onChange={onChange}
        onComplete={onSubmit}
        disabled={waiting}
        busy={busy}
      />
      <Button
        className="w-full justify-center"
        loading={busy}
        disabled={waiting || !isPin(value)}
        onClick={() => onSubmit(value)}
      >
        {t('platform.offline.unlock.pinAction')}
      </Button>
    </div>
  );
};

/**
 * The header's tries as a PIN try left them, from its answer (`pin.ts` writes them before it
 * answers): counted, with the wait it started or the one still running, after a wrong PIN or a try
 * during the wait; back to none after the right one. The screen then says where they stand without
 * reading the header again. A wipe leaves nothing to keep.
 */
export const afterPinTry = <H extends Pick<CopyHeader, 'failedPinAttempts' | 'pinRetryNotBefore'>>(
  header: H,
  answer: PinUnlock,
): H => {
  switch (answer.kind) {
    case 'held':
      return { ...header, failedPinAttempts: 0, pinRetryNotBefore: null };
    case 'wrong':
      return {
        ...header,
        failedPinAttempts: PIN_ATTEMPTS - answer.left,
        pinRetryNotBefore: answer.waitUntil ?? header.pinRetryNotBefore,
      };
    case 'wait':
      return {
        ...header,
        failedPinAttempts: PIN_ATTEMPTS - answer.left,
        pinRetryNotBefore: answer.until,
      };
    case 'wiped':
      return header;
  }
};
