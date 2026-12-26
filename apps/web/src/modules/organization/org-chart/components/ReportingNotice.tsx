// Whether requests follow the lines set on the chart, over the chart, for whoever sets them (P-ORG-4
// §4.8): what is still missing company-wide, and the switch, «بدء العمل بالتبعية» or stopping it.
//
// It asks first, and says what is missing where the choice is made: from that moment the whole
// company's requests go to other people. Stopping loses nothing, the lines stay set.
import { useState } from 'react';
import { type Locale, type ReportingStateDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { Button } from '../../../../shared/ui/Button';
import { Dialog } from '../../../../shared/ui/Dialog';
import { toast } from '../../../../shared/ui/toast/toast-store';
import { pluralKey } from '../../../../shared/lib/plural';
import { useSetReportingState } from '../org-chart-queries';

/** «على مستوى الشركة: …» — the jobs with no line and the people with no manager; null when none is left. */
const useRemaining = (state: ReportingStateDto, locale: Locale): string | null => {
  const t = useT();
  const { boxesWithoutLine, employeesWithoutManager } = state;
  if (boxesWithoutLine === 0 && employeesWithoutManager === 0) return null;
  const counted = (key: string, n: number): string => t(pluralKey(key, locale, n), { n });
  return t('organization.chart.reporting.remaining', {
    jobs: counted('organization.chart.reporting.missing', boxesWithoutLine),
    employees: counted('organization.chart.reporting.unmanaged', employeesWithoutManager),
  });
};

/** The question before the switch is turned, either way. */
export const ReportingSwitchDialog = ({
  state,
  locale,
  pending,
  onClose,
  onConfirm,
}: {
  state: ReportingStateDto;
  locale: Locale;
  pending: boolean;
  onClose: () => void;
  onConfirm: () => void;
}): JSX.Element => {
  const t = useT();
  const remaining = useRemaining(state, locale);
  const { employeesWithoutManager, employeesToHr } = state;
  // What is missing, and what becomes of those people's requests: a vacant job passes them up, and only
  // where nobody above can act do they reach HR.
  const gaps = [
    ...(remaining === null ? [] : [remaining]),
    ...(employeesWithoutManager > 0 ? [t('organization.chart.reporting.vacantUp')] : []),
    ...(employeesToHr > 0
      ? [
          t(pluralKey('organization.chart.reporting.toHr', locale, employeesToHr), {
            n: employeesToHr,
          }),
        ]
      : []),
  ];
  const act = state.active ? 'stop' : 'start';
  const close = pending ? () => undefined : onClose;
  return (
    <Dialog
      open
      onClose={close}
      title={t(`organization.chart.reporting.${act}Title`)}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={pending}>
            {t('common.cancel')}
          </Button>
          <Button onClick={onConfirm} loading={pending}>
            {t(`organization.chart.reporting.${act}`)}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
        <p>{t(`organization.chart.reporting.${act}Body`)}</p>
        {!state.active && gaps.length > 0 && (
          <p className="text-amber-700 dark:text-amber-400">{gaps.join(' ')}</p>
        )}
      </div>
    </Dialog>
  );
};

export const ReportingNotice = ({
  state,
  locale,
}: {
  state: ReportingStateDto;
  locale: Locale;
}): JSX.Element => {
  const t = useT();
  const [asking, setAsking] = useState(false);
  const turn = useSetReportingState();
  const remaining = useRemaining(state, locale);
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-300">
      <p>
        {t(
          state.active
            ? 'organization.chart.reporting.active'
            : 'organization.chart.reporting.notActive',
        )}
        {remaining !== null && (
          <span className="block text-xs text-slate-500 dark:text-slate-400">{remaining}</span>
        )}
      </p>
      <Button size="sm" variant="secondary" onClick={() => setAsking(true)}>
        {t(`organization.chart.reporting.${state.active ? 'stop' : 'start'}`)}
      </Button>
      {asking && (
        <ReportingSwitchDialog
          state={state}
          locale={locale}
          pending={turn.isPending}
          onClose={() => setAsking(false)}
          onConfirm={() =>
            turn.mutate(!state.active, {
              onSuccess: ({ active }) => {
                toast.success(t(`organization.chart.reporting.${active ? 'started' : 'stopped'}`));
                setAsking(false);
              },
            })
          }
        />
      )}
    </div>
  );
};
