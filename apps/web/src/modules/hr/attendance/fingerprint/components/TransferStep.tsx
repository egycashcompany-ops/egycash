// After a registration: the same fingerprints onto other machines, without pressing again. A branch,
// then its machines; choices at several branches are kept. The server says which machines can take the
// person, and each transfer is followed here until its machine has answered.
import { useState } from 'react';
import { type HrFpTransferDto, type HrFpTransferTargetDto } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { formatNumber } from '../../../../../shared/lib/format';
import { Button } from '../../../../../shared/ui/Button';
import { CheckIcon, SwapIcon } from '../../../../../shared/ui/icons';
import { LoadingState } from '../../../../../shared/ui/states/LoadingState';
import { MainAction } from '../../../../it/components/fp-floor';
import { useTransfer, useTransferTargets, useTransfers } from '../fingerprint-registration-api';
import { artOf, byBranch, transferOpen } from '../lib/registration';
import { BranchTiles } from './BranchTiles';

const REASON = ['algorithm', 'admin', 'otherPerson'];

export const TransferStep = ({
  machineKey,
  userId,
  name,
  onAnotherFinger,
  onAnotherPerson,
}: {
  machineKey: string;
  userId: string;
  name: string;
  onAnotherFinger: () => void;
  onAnotherPerson: () => void;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((s) => s.locale.locale);
  const [branchKey, setBranchKey] = useState<string | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set());
  const [made, setMade] = useState<Record<string, HrFpTransferDto>>({});
  const [sending, setSending] = useState(false);
  const reach = useTransferTargets(machineKey, userId);
  const followed = useTransfers();
  const transfer = useTransfer();

  const targets = reach.data?.targets ?? [];
  const available = reach.data?.available === true;
  const branches = byBranch(targets, locale);
  const branch = branches.length === 1 ? branches[0] : branches.find((b) => b.key === branchKey);

  /** This page's transfer to a machine, as last heard. */
  const last = (key: string): HrFpTransferDto | null => {
    const mine = made[key];
    return mine === undefined ? null : (followed.data?.find((x) => x.id === mine.id) ?? mine);
  };
  const free = (m: HrFpTransferTargetDto): boolean => {
    const l = last(m.key);
    return available && m.block === null && (l === null || l.status === 'failed');
  };
  const picked = targets.filter((m) => chosen.has(m.key) && free(m));

  const toggle = (key: string): void =>
    setChosen((s) => {
      const next = new Set(s);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const send = async (): Promise<void> => {
    setSending(true);
    for (const m of picked) {
      try {
        const x = await transfer.mutateAsync({
          fromMachineKey: machineKey,
          toMachineKey: m.key,
          userId,
        });
        setMade((d) => ({ ...d, [m.key]: x }));
      } catch {
        // Toasted by the app's own handler; the machine stays chosen, to try again.
        continue;
      }
      toggle(m.key);
    }
    setSending(false);
  };

  const pillFor = (m: HrFpTransferTargetDto): { s: string; text: string } | null => {
    const l = last(m.key);
    if (l !== null)
      return {
        s: l.status === 'done' ? 'ok' : l.status === 'failed' ? 'bad' : 'warn',
        text: t(`attendance.fpReg.transfer.status.${l.status}`),
      };
    if (m.block !== null)
      return {
        s: 'off',
        text: t(
          REASON.includes(m.block)
            ? `attendance.fpReg.transfer.block.${m.block}`
            : `attendance.fpReg.state.${m.block}`,
        ),
      };
    return m.has ? { s: 'ok', text: t('attendance.fpReg.transfer.has') } : null;
  };

  return (
    <div className="flex flex-col items-center gap-7">
      <div className="flex flex-col items-center gap-3 text-center">
        <span className="grid h-16 w-16 place-items-center rounded-full bg-[var(--fp-ok-fill)] text-white">
          <CheckIcon className="h-9 w-9" />
        </span>
        <h2 className="fpr-ask" role="status">
          {t('attendance.fpReg.registered', { name })}
        </h2>
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="secondary" onClick={onAnotherFinger}>
            {t('attendance.fpReg.anotherFinger')}
          </Button>
          <Button onClick={onAnotherPerson}>{t('attendance.fpReg.nextPerson')}</Button>
        </div>
      </div>

      {reach.isLoading && <LoadingState />}
      {reach.data !== undefined && targets.length > 0 && (
        <>
          <hr className="w-full border-[color:var(--ln)]" />
          {!available && (
            <p className="fp-warn font-semibold" role="status">
              {t('attendance.fpReg.transfer.unavailable')}
            </p>
          )}
          {branches.length > 1 && (
            <section className="w-full space-y-4">
              <h3 className="fpr-ask">{t('attendance.fpReg.ask.transferBranch')}</h3>
              <BranchTiles
                label={t('attendance.fpReg.ask.transferBranch')}
                branches={branches.map((b) => ({
                  key: b.key,
                  label: b.label,
                  up: b.machines.some((m) => m.state !== 'serverOffline'),
                  chosen: b.machines.some((m) => picked.includes(m)),
                }))}
                selected={branchKey}
                onSelect={setBranchKey}
              />
            </section>
          )}
          {branch !== undefined && (
            <section className="fp-fade w-full space-y-4" key={branch.key}>
              <h3 className="fpr-ask">{t('attendance.fpReg.ask.transferMachine')}</h3>
              <div className="fpr-tiles">
                {branch.machines.map((m) => {
                  const l = last(m.key);
                  const can = free(m);
                  const on = can && chosen.has(m.key);
                  const pill = pillFor(m);
                  return (
                    <button
                      key={m.key}
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      disabled={!can || sending}
                      title={l?.status === 'failed' ? (l.message ?? undefined) : undefined}
                      onClick={() => toggle(m.key)}
                      className="fpr-tile"
                      data-dim={!can && l === null}
                      data-done={l?.status === 'done'}
                    >
                      <img src={artOf(m)} alt="" className="h-24 object-contain" />
                      {m.name}
                      {pill !== null && (
                        <span className="fpo-pill" data-s={pill.s}>
                          {pill.text}
                        </span>
                      )}
                      {l !== null && transferOpen(l) ? (
                        <span className="fps-spin absolute end-3 top-3" aria-hidden />
                      ) : (
                        (can || l?.status === 'done') && (
                          <span className="tick" aria-hidden>
                            {(on || l?.status === 'done') && <CheckIcon className="h-4 w-4" />}
                          </span>
                        )
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          )}
          {picked.length > 0 && (
            <MainAction
              icon={sending ? <span className="fps-spin" /> : <SwapIcon />}
              label={t('attendance.fpReg.transfer.submit', {
                n: formatNumber(picked.length, locale),
              })}
              disabled={sending}
              onClick={() => void send()}
            />
          )}
        </>
      )}
    </div>
  );
};
