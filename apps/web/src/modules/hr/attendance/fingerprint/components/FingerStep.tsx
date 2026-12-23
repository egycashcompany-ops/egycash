// Which finger, then three presses of it on the machine: a picture of the machine and three lamps, so
// the person at it can be told what to do without reading.
import { useState } from 'react';
import { IT_FP_ENROLL_PRESSES, type HrFpMachineDto, type HrFpRequestDto } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { formatNumber } from '../../../../../shared/lib/format';
import { Button } from '../../../../../shared/ui/Button';
import { AlertIcon, CheckIcon, FingerprintIcon } from '../../../../../shared/ui/icons';
import { MainAction } from '../../../../it/components/fp-floor';
import { HandPicker } from '../../../../it/components/fp-ui';
import { useRegister } from '../fingerprint-registration-api';
import { artOf, requestOpen } from '../lib/registration';
import { type Person } from './PersonStep';

export const FingerStep = ({
  machine,
  person,
  done,
  onAdded,
  onSent,
}: {
  machine: HrFpMachineDto;
  person: Person;
  /** The fingers registered for them since the page took them up. */
  done: number[];
  /** They are on the machine now, so trying again never adds them twice. */
  onAdded: () => void;
  onSent: (r: HrFpRequestDto) => void;
}): JSX.Element => {
  const t = useT();
  const [finger, setFinger] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const register = useRegister();

  const start = async (): Promise<void> => {
    if (finger === null) return;
    const to = { machineKey: machine.key, userId: person.id };
    setSending(true);
    try {
      if (person.isNew) {
        await register.mutateAsync({
          kind: 'add_person',
          ...to,
          params: { name: person.name ?? '' },
        });
        onAdded();
      }
      onSent(await register.mutateAsync({ kind: 'enroll_finger', ...to, params: { finger } }));
    } catch {
      // Toasted by the app's own handler; what was chosen stays.
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col items-center gap-6">
      <h2 className="fpr-ask">{t('attendance.fpReg.ask.finger')}</h2>
      {/* The left hand stays on the left in Arabic too, as the person sees their own hands. */}
      <div dir="ltr" className="[&_figure]:max-w-[140px] sm:[&_figure]:max-w-[210px]">
        <HandPicker selected={finger} onSelect={setFinger} done={done} t={t} />
      </div>
      <MainAction
        icon={sending ? <span className="fps-spin" /> : <FingerprintIcon />}
        label={t('attendance.fpReg.start')}
        disabled={finger === null || sending}
        onClick={() => void start()}
      />
    </div>
  );
};

export const PressStep = ({
  request: r,
  machine,
  onRetry,
}: {
  request: HrFpRequestDto;
  machine: HrFpMachineDto;
  onRetry: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((s) => s.locale.locale);
  const ok = r.status === 'succeeded';
  const failed = !ok && !requestOpen(r);
  const reading = r.status === 'running';
  return (
    <div className="flex flex-col items-center gap-5 text-center">
      <img
        src={artOf({ state: failed ? 'unreachable' : 'ready', busy: reading })}
        alt=""
        className="h-44 object-contain"
      />
      <h2 className="fpr-ask" role="status">
        {t(
          failed
            ? 'attendance.fpReg.press.failed'
            : reading
              ? 'attendance.fpReg.press.now'
              : ok
                ? 'it.fp.m.enrol.progress.done'
                : 'attendance.fpReg.press.wait',
        )}
      </h2>
      {failed ? (
        <>
          {r.message !== null && (
            <p className="fpo-sub flex items-center gap-2" dir="auto">
              <AlertIcon className="fp-bad h-4 w-4 flex-none" />
              {r.message}
            </p>
          )}
          <Button onClick={onRetry}>{t('attendance.fpReg.tryAgain')}</Button>
        </>
      ) : (
        <div className="flex gap-4" aria-hidden>
          {Array.from({ length: IT_FP_ENROLL_PRESSES }, (_, i) => {
            const got = ok || i < r.presses;
            const next = reading && i === r.presses;
            return (
              <span key={i} className="fpr-press" data-s={got ? 'got' : next ? 'next' : undefined}>
                {got ? <CheckIcon className="h-7 w-7" /> : formatNumber(i + 1, locale)}
              </span>
            );
          })}
        </div>
      )}
      <p className="sr-only">{machine.name}</p>
    </div>
  );
};

export const PRESS_CSS = `
.fpr-press{display:grid;place-items:center;width:64px;height:64px;border-radius:99px;border:3px solid var(--fp-line2);font-size:22px;font-weight:800;color:var(--mute)}
.fpr-press[data-s=got]{border-color:var(--fp-ok-fill);background:var(--fp-ok-fill);color:#fff}
.fpr-press[data-s=next]{border-color:var(--fp-br);color:var(--fp-br-ink);animation:fpr-beat 1.1s ease-in-out infinite}
@keyframes fpr-beat{50%{transform:scale(1.1);box-shadow:0 0 0 8px var(--fp-br-soft)}}
`;
