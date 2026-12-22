// `/attendance/fingerprint-registration` — «تسجيل البصمات»: a person and their fingers onto a machine
// of the reader's own branches, then from there to other machines. One question at a time (owner,
// 2026-12-22: «clear and easy for him to understand how he will register new person»): the device, the
// person, the finger, the transfer. Deleting, machine admins and settings are IT's
// (`/it/fingerprint-machines`), and this page's API has no way to ask for them.
import { useEffect, useMemo, useState } from 'react';
import { type HrFpRequestDto } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { useAppSelector } from '../../../../../store';
import { PageContainer } from '../../../../../platform/layout/PageContainer';
import { toReaderDigits } from '../../../../../shared/lib/format';
import { HistoryIcon } from '../../../../../shared/ui/icons';
import { SideLayer } from '../../../../../shared/ui/SideLayer';
import { ErrorState } from '../../../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../../../shared/ui/states/LoadingState';
import { DockAction, FLOOR_CSS } from '../../../../it/components/fp-floor';
import { PropImg, usePropArt } from '../../../../it/components/fp-props';
import { SignalStyles } from '../../../../it/components/fp-signal';
import { FpStyles } from '../../../../it/components/fp-ui';
import { BranchTiles, TILES_CSS } from '../components/BranchTiles';
import { FingerStep, PRESS_CSS, PressStep } from '../components/FingerStep';
import { PersonStep, type Person } from '../components/PersonStep';
import { RecentRegistrations } from '../components/RecentRegistrations';
import { RegistrationWires, WIRES_CSS } from '../components/RegistrationWires';
import { STEPS_CSS, Steps, type Step } from '../components/Steps';
import { TransferStep } from '../components/TransferStep';
import {
  useRecentRegistrations,
  useRegistration,
  useRegistrationMachines,
  useTransfers,
} from '../fingerprint-registration-api';
import { byBranch, requestOpen } from '../lib/registration';

const CSS = FLOOR_CSS + STEPS_CSS + TILES_CSS + WIRES_CSS + PRESS_CSS;

export const FingerprintRegistrationPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((s) => s.locale.locale);
  const { art } = usePropArt();
  const machines = useRegistrationMachines();
  const recent = useRecentRegistrations();
  const transfers = useTransfers();
  const [step, setStep] = useState<Step>('machine');
  const [branchKey, setBranchKey] = useState<string | null>(null);
  const [machineKey, setMachineKey] = useState<string | null>(null);
  const [person, setPerson] = useState<Person | null>(null);
  const [done, setDone] = useState<number[]>([]);
  const [sent, setSent] = useState<HrFpRequestDto | null>(null);
  const [logOpen, setLogOpen] = useState(false);

  const branches = useMemo(() => byBranch(machines.data ?? [], locale), [machines.data, locale]);
  const branch =
    (branches.length === 1 ? branches[0] : branches.find((b) => b.key === branchKey)) ?? null;
  const machine = branch?.machines.find((m) => m.key === machineKey) ?? null;

  const followed = useRegistration(sent);
  const request = sent === null ? null : (followed.data ?? sent);
  const finished = request?.status === 'succeeded' ? request.finger : null;
  useEffect(() => {
    if (finished === null) return;
    setDone((d) => (d.includes(finished) ? d : [...d, finished]));
    setSent(null);
    setStep('transfer');
  }, [finished]);

  const forget = (): void => {
    setSent(null);
    setPerson(null);
    setDone([]);
  };
  // A machine that has left the list takes its steps with it.
  const now: Step =
    machine === null ? 'machine' : person === null && step !== 'machine' ? 'person' : step;
  const personName = person === null ? null : (person.name ?? toReaderDigits(person.id, locale));

  return (
    <PageContainer>
      <FpStyles />
      <SignalStyles />
      <style>{CSS}</style>
      <div className="fps fpo">
        <header className="fpo-bar">
          <h1 className="fpo-h1 min-w-0 flex-1">{t('attendance.fpReg.title')}</h1>
          <div className="fpo-dock">
            <DockAction
              icon={<HistoryIcon />}
              label={t('attendance.fpReg.recent')}
              onClick={() => setLogOpen(true)}
            />
          </div>
        </header>

        {machines.data === undefined ? (
          <div className="fpo-panel p-4">
            {machines.isError ? (
              <ErrorState error={machines.error} onRetry={() => void machines.refetch()} />
            ) : (
              <LoadingState />
            )}
          </div>
        ) : branches.length === 0 ? (
          <div className="fpo-panel fpo-empty">
            <PropImg art={art} name="server" size={88} />
            <p className="text-[15px] font-semibold text-[color:var(--ink)]">
              {t('attendance.fpReg.none')}
            </p>
            <p>{t('attendance.fpReg.noneHint')}</p>
          </div>
        ) : (
          <div className="space-y-4">
            <Steps
              now={now}
              got={{
                machine: machine?.name ?? null,
                person: personName,
                finger:
                  request?.finger == null ? null : t(`it.fp.finger.${String(request.finger)}`),
              }}
              onBack={
                now === 'transfer' || (request !== null && requestOpen(request))
                  ? null
                  : (s) => {
                      setSent(null);
                      setStep(s);
                    }
              }
            />

            <section key={now} className="fpo-panel fpr-panel fp-fade">
              {now === 'machine' ? (
                <div className="space-y-7">
                  {branches.length > 1 && (
                    <div className="space-y-5">
                      <h2 className="fpr-ask">{t('attendance.fpReg.ask.branch')}</h2>
                      <BranchTiles
                        label={t('attendance.fpReg.ask.branch')}
                        branches={branches.map((b) => ({
                          key: b.key,
                          label: b.label,
                          up: b.machines.some((m) => m.state !== 'serverOffline'),
                        }))}
                        selected={branchKey}
                        onSelect={setBranchKey}
                      />
                    </div>
                  )}
                  {branch !== null && (
                    <div className="fp-fade space-y-5" key={branch.key}>
                      <h2 className="fpr-ask">{t('attendance.fpReg.ask.machine')}</h2>
                      <RegistrationWires
                        branch={branch.label}
                        machines={branch.machines}
                        selected={machineKey}
                        onSelect={(key) => {
                          // An ID may be someone else's on another machine, so the person goes too.
                          if (key !== machineKey) forget();
                          setMachineKey(key);
                          setStep('person');
                        }}
                      />
                    </div>
                  )}
                </div>
              ) : machine === null ? null : now === 'person' || person === null ? (
                <PersonStep
                  machine={machine}
                  person={person}
                  onPerson={(p) => {
                    if (p.id !== person?.id) setDone([]);
                    setPerson(p);
                    setStep('finger');
                  }}
                />
              ) : now === 'transfer' ? (
                <TransferStep
                  machineKey={machine.key}
                  userId={person.id}
                  name={personName ?? ''}
                  onAnotherFinger={() => setStep('finger')}
                  onAnotherPerson={() => {
                    forget();
                    setStep('person');
                  }}
                />
              ) : request !== null ? (
                <PressStep request={request} machine={machine} onRetry={() => setSent(null)} />
              ) : (
                <FingerStep
                  machine={machine}
                  person={person}
                  done={done}
                  onAdded={() => setPerson({ ...person, isNew: false })}
                  onSent={setSent}
                />
              )}
            </section>
          </div>
        )}
      </div>

      <SideLayer
        open={logOpen}
        onClose={() => setLogOpen(false)}
        title={t('attendance.fpReg.recent')}
        side={locale === 'ar' ? 'left' : 'right'}
        width="lg"
      >
        <RecentRegistrations requests={recent.data ?? []} transfers={transfers.data ?? []} />
      </SideLayer>
    </PageContainer>
  );
};
