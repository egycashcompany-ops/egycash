// «تقييمات تنتظر كتابتك» — what the reader has to write, as the evaluator a review names (P-HR-PRF D4).
// On «أدائي» because most evaluators hold no key to the reviews screen, and drawn only when there is
// something to write, or when that could not be read.
import { useState } from 'react';
import { type Locale, type PerformanceReviewToWriteDto } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { Button, Card, CardHeader, ErrorState, StatusBadge } from '../../../../shared/ui';
import { usePerformanceReviewsToWrite } from '../api/performance-queries';
import { AssessmentDialog } from './AssessmentDialog';

export const ReviewsToWrite = (): JSX.Element | null => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { data, isError, error, refetch } = usePerformanceReviewsToWrite();
  // The review itself and not its id: the list is read again by itself, and one that comes back without
  // it, or fails, must not close a window somebody is writing in.
  const [open, setOpen] = useState<PerformanceReviewToWriteDto | null>(null);
  const reviews = data ?? [];

  if (isError && data === undefined) {
    return <ErrorState error={error} onRetry={() => void refetch()} />;
  }
  if (reviews.length === 0 && open === null) return null;

  return (
    <Card className="mb-6">
      <CardHeader title={t('performance.mine.toWrite')} />
      <ul className="divide-y divide-slate-200 dark:divide-slate-800">
        {reviews.map((review) => (
          <li
            key={review.id}
            className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
          >
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                {review.employeeName}{' '}
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400" dir="ltr">
                  {review.employeeCode}
                </span>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {review.cycleName[locale]}
              </p>
            </div>
            <div className="flex items-center gap-3">
              {review.returnedReason !== null && (
                <StatusBadge tone="warning" label={t('performance.review.sentBack')} />
              )}
              <Button size="sm" onClick={() => setOpen(review)}>
                {t('performance.mine.write')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {open !== null && (
        <AssessmentDialog
          review={open}
          cycle={{ scale: open.scale }}
          onClose={() => setOpen(null)}
        />
      )}
    </Card>
  );
};
