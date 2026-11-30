// A branch server's automatic sync times and a machine's clock, as IT › Fingerprint machines shows and
// changes them (2026-11-30: «I can access any branch as I like and make modifications about the sync
// time that this branch put … also the clock, I need to control it through ECMS»).
//
// The times are the branch server's own Settings › Automatic sync: ECMS sends the new ones and the
// server saves them exactly as if they had been set there, so its connector takes them at once.
import { useEffect, useState } from 'react';
import { type ItFpMachineDto, type ItFpSchedule, type ItFpServerDto, type Locale } from '@ecms/contracts';
import { Button } from '../../../shared/ui/Button';
import { Dialog } from '../../../shared/ui/Dialog';
import { Field, Input, Switch } from '../../../shared/ui/form';
import { toast } from '../../../shared/ui/toast/toast-store';
import { PlusIcon, TrashIcon } from '../../../shared/ui/icons';
import { formatNumber } from '../../../shared/lib/format';
import { useSetServerSchedule } from '../api/fingerprint-fleet-api';

type T = (key: string, params?: Record<string, string | number>) => string;

const MAX_TIMES = 12;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** «09:30 · 17:30 · on reconnect · live», or what the server can't do yet. */
export const scheduleText = (s: ItFpSchedule | null | undefined, t: T): string => {
  if (s == null) return t('it.fp.sched.unknown');
  const parts = [s.times.length ? s.times.join(' · ') : t('it.fp.sched.none')];
  if (s.onReconnect) parts.push(t('it.fp.sched.reconnectShort'));
  if (s.live) parts.push(t('it.fp.sched.liveShort'));
  return parts.join(' · ');
};

/** A length of time in words: «45 seconds», «3 minutes», «2 hours». */
const duration = (seconds: number, t: T, locale: Locale): string => {
  const s = Math.abs(seconds);
  if (s < 90) return t('it.fp.dur.s', { n: formatNumber(Math.round(s), locale) });
  if (s < 90 * 60) return t('it.fp.dur.m', { n: formatNumber(Math.round(s / 60), locale) });
  return t('it.fp.dur.h', { n: formatNumber(Math.round(s / 3600), locale) });
};

/** Off by more than this, the machine's clock deserves a word on its page. */
export const CLOCK_WARN_SECONDS = 120;

/** «On time», «3 minutes fast», «2 hours slow» — or that the next sync will read it. */
export const clockText = (clock: ItFpMachineDto['clock'] | undefined, t: T, locale: Locale): string => {
  if (clock == null) return t('it.fp.clock.unknown');
  if (Math.abs(clock.driftSeconds) < 60) return t('it.fp.clock.onTime');
  const n = duration(clock.driftSeconds, t, locale);
  return clock.driftSeconds > 0 ? t('it.fp.clock.fast', { n }) : t('it.fp.clock.slow', { n });
};

export const ScheduleDialog = ({ server, onClose, t }: { server: ItFpServerDto | null; onClose: () => void; t: T }): JSX.Element => {
  const save = useSetServerSchedule();
  const [times, setTimes] = useState<string[]>([]);
  const [onReconnect, setOnReconnect] = useState(true);
  const [live, setLive] = useState(true);

  // Each time the dialog opens, it starts from what that server reported last.
  useEffect(() => {
    if (server?.schedule) {
      setTimes(server.schedule.times);
      setOnReconnect(server.schedule.onReconnect);
      setLive(server.schedule.live);
    }
  }, [server]);

  const cleaned = times.map((x) => x.trim());
  const bad = cleaned.findIndex((x) => !HHMM.test(x));
  const dupe = cleaned.findIndex((x, i) => cleaned.indexOf(x) !== i);
  const ready = server !== null && server.schedule !== null && server.online && bad < 0 && dupe < 0;

  const submit = async () => {
    if (!ready) return;
    try {
      await save.mutateAsync({ serverId: server.serverId, times: [...cleaned].sort(), onReconnect, live });
      toast.success(t('it.fp.sched.sent', { server: server.name }), t('it.fp.sched.sentHint'));
      onClose();
    } catch (e) {
      toast.error(t('it.fp.toast.failed'), e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Dialog
      open={server !== null}
      onClose={onClose}
      title={t('it.fp.sched.title', { server: server?.name ?? '' })}
      description={t('it.fp.sched.hint')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('it.fp.cancel')}
          </Button>
          <Button loading={save.isPending} disabled={!ready} onClick={() => void submit()}>
            {t('it.fp.sched.save')}
          </Button>
        </>
      }
    >
      {server !== null && server.schedule === null ? (
        <p className="text-sm text-slate-600 dark:text-slate-300">{t('it.fp.sched.old')}</p>
      ) : (
        <div className="space-y-5">
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700 dark:text-slate-200">{t('it.fp.sched.times')}</legend>
            <ul className="space-y-2">
              {times.map((x, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Field
                    label={t('it.fp.sched.timeN', { n: i + 1 })}
                    htmlFor={`fp-sched-${i}`}
                    className="w-40"
                    {...(i === bad ? { error: t('it.fp.sched.badTime') } : i === dupe ? { error: t('it.fp.sched.dupe') } : {})}
                  >
                    <Input id={`fp-sched-${i}`} type="time" dir="ltr" value={x} onChange={(e) => setTimes((all) => all.map((y, j) => (j === i ? e.target.value : y)))} />
                  </Field>
                  <Button
                    variant="ghost-danger"
                    size="icon"
                    className="mt-6"
                    aria-label={t('it.fp.sched.remove', { time: x || '—' })}
                    onClick={() => setTimes((all) => all.filter((_, j) => j !== i))}
                  >
                    <TrashIcon className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
            {times.length === 0 && <p className="text-sm text-slate-500 dark:text-slate-400">{t('it.fp.sched.none')}</p>}
            <Button
              variant="secondary"
              size="sm"
              className="mt-3"
              disabled={times.length >= MAX_TIMES}
              leftIcon={<PlusIcon className="h-4 w-4" />}
              onClick={() => setTimes((all) => [...all, '12:00'])}
            >
              {t('it.fp.sched.add')}
            </Button>
          </fieldset>
          <Switch label={t('it.fp.sched.reconnect')} checked={onReconnect} onChange={(e) => setOnReconnect(e.target.checked)} />
          <Switch label={t('it.fp.sched.live')} checked={live} onChange={(e) => setLive(e.target.checked)} />
          {server !== null && !server.online && <p className="text-sm text-red-600 dark:text-red-400">{t('it.fp.sched.offline', { server: server.name })}</p>}
        </div>
      )}
    </Dialog>
  );
};
