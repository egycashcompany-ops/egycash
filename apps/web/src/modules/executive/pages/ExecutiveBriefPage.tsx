// «الموجز اليومي» — the day on one A4 page, previewed here exactly as it prints
// (docs/12-planning/executive-module-design.md §6).
import { useMemo } from 'react';
import { cairoYmd } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useCan } from '../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { LoadingState } from '../../../shared/ui/states/LoadingState';
import { PrinterIcon } from '../../../shared/ui/icons';
import { toast } from '../../../shared/ui/toast/toast-store';
import { openPrintDocument } from '../../../shared/lib/print-window';
import {
  useAppointments,
  useDiarySummary,
  useExecutiveDecisions,
  useExecutiveFigures,
} from '../api/executive-queries';
import { AsOf } from '../components/AsOf';
import { briefDocument } from '../lib/brief-document';

const DECISIONS_READ = 25;

export const ExecutiveBriefPage = (): JSX.Element => {
  const t = useT();
  const can = useCan();
  const seesDecisions = can('executiveDecision.view');
  const seesDiary = can('executiveDiary.view');
  const figures = useExecutiveFigures({ period: 'day' });
  const decisions = useExecutiveDecisions({ page: 1, pageSize: DECISIONS_READ }, seesDecisions);
  const appointments = useAppointments(cairoYmd(new Date()), seesDiary);
  const diary = useDiarySummary(seesDiary);

  // A section the reader may see is waited for, and never printed empty because it failed.
  const reads = [
    figures,
    ...(seesDecisions ? [decisions] : []),
    ...(seesDiary ? [appointments, diary] : []),
  ];
  const failed = reads.find((read) => read.isError && read.data === undefined);
  const html = useMemo(
    () =>
      figures.data === undefined ||
      (seesDecisions && decisions.data === undefined) ||
      (seesDiary && (appointments.data === undefined || diary.data === undefined))
        ? null
        : briefDocument({
            dto: figures.data,
            decisions:
              decisions.data === undefined
                ? null
                : {
                    rows: decisions.data.data,
                    total: decisions.data.meta?.totalItems ?? 0,
                    isShort: (decisions.data.meta?.unavailable ?? []).length > 0,
                  },
            appointments: appointments.data?.items ?? null,
            diary: diary.data ?? null,
          }),
    [figures.data, decisions.data, appointments.data, diary.data, seesDecisions, seesDiary],
  );

  const print = (): void => {
    if (html !== null && openPrintDocument(html) === null)
      toast.error(t('executive.brief.blocked'));
  };

  return (
    <PageContainer>
      <PageHeader
        title={t('executive.nav.brief')}
        figures={<AsOf dto={figures.data} />}
        actions={
          <Button
            size="sm"
            leftIcon={<PrinterIcon className="h-4 w-4" />}
            disabled={html === null}
            onClick={print}
          >
            {t('executive.brief.print')}
          </Button>
        }
      />
      {failed !== undefined ? (
        <ErrorState error={failed.error} onRetry={() => void failed.refetch()} />
      ) : html === null ? (
        <LoadingState />
      ) : (
        <Card className="mx-auto max-w-4xl overflow-hidden">
          <iframe
            title={t('executive.nav.brief')}
            srcDoc={html}
            sandbox=""
            className="block h-[297mm] w-full bg-white"
          />
        </Card>
      )}
    </PageContainer>
  );
};
