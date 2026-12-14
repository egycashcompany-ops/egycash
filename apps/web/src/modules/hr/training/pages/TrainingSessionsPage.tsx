// The deliveries (P-HR-TRN D2) — the screen that is somebody's daily work.
//
// THE TRANSITION BUTTONS ARE THE POINT. A session is scheduled, then it runs, then it is either
// completed or called off, and each of those is a decision with consequences: completing is what
// will qualify the people in the room (D7), and cancelling is what tells them not to come. So the
// screen offers exactly the transitions the state machine allows, and offers a REASON field for
// the one that needs it — the server refuses a reasonless cancellation, and this means the person
// finds out before they click rather than after.
//
// SEATS READ AS «—» UNTIL T3, and that is the truth rather than a placeholder: nothing can occupy
// a seat until the enrollment collection exists. A number that said «0 of 20» would imply we had
// counted.
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  TRAINING_SESSION_STATUSES,
  type Locale,
  type TrainingSessionDto,
  type TrainingSessionStatus,
} from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { Can } from '../../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../../platform/layout/PageContainer';
import { DataTable, type Column } from '../../../../shared/ui/DataTable';
import { Pagination } from '../../../../shared/ui/Pagination';
import { Button } from '../../../../shared/ui/Button';
import { Dialog } from '../../../../shared/ui/Dialog';
import { SearchInput } from '../../../../shared/ui';
import { Field, Input, Textarea } from '../../../../shared/ui/form';
import { SearchableSelect } from '../../../../shared/ui/SearchableSelect';
import { FilterBar } from '../../../../shared/ui/FilterBar';
import { MultiSelect } from '../../../../shared/ui/MultiSelect';
import { readList, writeList } from '../../../../shared/lib/list-param';
import { SEARCH_FITS_TEXT } from '../../recruitment/job-offers/components/OfferFilters';
import { formatDate, toReaderNumeral } from '../../../../shared/lib/format';
import { toast } from '../../../../shared/ui/toast/toast-store';
import { SessionStatusBadge } from '../components/SessionStatusBadge';
import { CompleteSessionDialog } from '../components/CompleteSessionDialog';
import {
  useActiveTrainingCourses,
  useCreateTrainingSession,
  useTrainingSessions,
  useTransitionTrainingSession,
} from '../api/training-queries';
import { useRememberedFilters } from '../../../../shared/lib/useRememberedFilters';

/** Remembered across visits: this screen's filters. `page` is derived, never kept. */
const REMEMBERED_FILTERS = [
  'q',
  'status',
] as const;

const DEFAULT_PAGE_SIZE = 25;

/**
 * Which buttons each status offers — the client half of `session-rules.ts`'s machine.
 *
 * `complete` is in this list but NOT in the transition schema, and that asymmetry is the point:
 * completing is a button here and a different endpoint there, because it names the people it
 * qualifies (D7) rather than only changing a status. The row offers three buttons; two of them
 * open a confirmation and the third opens the roster.
 */
const ACTIONS: Readonly<
  Record<TrainingSessionStatus, readonly ('start' | 'complete' | 'cancel')[]>
> = {
  scheduled: ['start', 'cancel'],
  running: ['complete', 'cancel'],
  completed: [],
  cancelled: [],
};

const ScheduleDialog = ({ onClose }: { onClose: () => void }): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const { data: courses = [] } = useActiveTrainingCourses();
  const create = useCreateTrainingSession();
  const [courseId, setCourseId] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [location, setLocation] = useState('');
  const [trainerName, setTrainerName] = useState('');
  const [capacity, setCapacity] = useState('');

  const complete = courseId !== '' && startsAt !== '' && endsAt !== '';

  const submit = async (): Promise<void> => {
    try {
      await create.mutateAsync({
        courseId,
        startsAt: new Date(startsAt),
        endsAt: new Date(endsAt),
        ...(location.trim() === '' ? {} : { location: location.trim() }),
        ...(trainerName.trim() === '' ? {} : { trainerName: trainerName.trim() }),
        ...(capacity.trim() === '' ? {} : { capacity: Number(capacity) }),
      });
      toast.success(t('training.session.scheduled'));
      onClose();
    } catch {
      // surfaced globally
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('training.session.new')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={create.isPending} disabled={!complete} onClick={() => void submit()}>
            {t('training.session.schedule')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label={t('training.session.course')} required>
          <SearchableSelect
            value={courseId}
            onChange={setCourseId}
            options={courses.map((course) => ({ value: course.id, label: course.name[locale] }))}
          />
        </Field>
        <Field label={t('training.session.startsAt')} required>
          <Input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} dir="ltr" />
        </Field>
        <Field label={t('training.session.endsAt')} required>
          <Input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} dir="ltr" />
        </Field>
        <Field label={t('training.session.location')}>
          <Input value={location} onChange={(e) => setLocation(e.target.value)} />
        </Field>
        <Field label={t('training.session.trainer')}>
          <Input value={trainerName} onChange={(e) => setTrainerName(e.target.value)} />
        </Field>
        {/* Left empty means unlimited (D5), which is why the hint says so rather than defaulting to a number. */}
        <Field label={t('training.session.capacity')} hint={t('training.session.capacityHint')}>
          <Input type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} dir="ltr" />
        </Field>
      </div>
    </Dialog>
  );
};

/** Cancelling asks why; starting and completing do not. */
const TransitionDialog = ({
  session,
  action,
  onClose,
}: {
  session: TrainingSessionDto;
  action: 'start' | 'cancel';
  onClose: () => void;
}): JSX.Element => {
  const t = useT();
  const transition = useTransitionTrainingSession();
  const [reason, setReason] = useState('');
  const needsReason = action === 'cancel';

  const submit = async (): Promise<void> => {
    try {
      await transition.mutateAsync({
        id: session.id,
        body: {
          action,
          ...(needsReason ? { reason: reason.trim() } : {}),
          version: session.version,
        },
      });
      toast.success(t(`training.session.done.${action}`));
      onClose();
    } catch {
      // surfaced globally
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t(`training.session.action.${action}`)}
      description={t(`training.session.confirm.${action}`)}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant={action === 'cancel' ? 'danger' : 'primary'}
            loading={transition.isPending}
            disabled={needsReason && reason.trim() === ''}
            onClick={() => void submit()}
          >
            {t(`training.session.action.${action}`)}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">
        {`${session.code} · ${session.courseKey}`}
      </p>
      {needsReason && (
        <Field label={t('training.session.cancelReason')} required>
          <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      )}
    </Dialog>
  );
};

export const TrainingSessionsPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);
  const [scheduling, setScheduling] = useState(false);
  const [acting, setActing] = useState<{
    session: TrainingSessionDto;
    action: 'start' | 'cancel';
  } | null>(null);
  // Completion is its own dialog: a list of who qualified, not a confirmation (D7).
  const [completing, setCompleting] = useState<TrainingSessionDto | null>(null);

  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1);
  const search = sp.get('q') ?? '';
  // «هنخلي كل الفلترز multi»: several statuses, ORed; a value the vocabulary lacks (an old link) is dropped.
  const statuses = readList(sp, 'status').filter((s): s is TrainingSessionStatus =>
    (TRAINING_SESSION_STATUSES as readonly string[]).includes(s),
  );
  const params = {
    page,
    pageSize: DEFAULT_PAGE_SIZE,
    ...(search === '' ? {} : { search }),
    ...(statuses.length === 0 ? {} : { status: statuses.join(',') }),
  };
  const { data, isLoading, isError, error, refetch } = useTrainingSessions(params);

  const patch = (updates: Record<string, string | null>): void => {
    const next = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(updates)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    setSp(next);
  };

  const columns: Column<TrainingSessionDto>[] = [
    {
      key: 'code',
      header: t('training.session.code'),
      render: (s) => (
        <span className="font-mono text-xs" dir="ltr">
          {s.code}
        </span>
      ),
    },
    {
      key: 'course',
      header: t('training.session.course'),
      render: (s) => <span>{s.courseName[locale]}</span>,
    },
    {
      key: 'when',
      header: t('training.session.when'),
      render: (s) => <span>{formatDate(s.startsAt, locale)}</span>,
    },
    {
      key: 'where',
      header: t('training.session.location'),
      render: (s) => <span>{s.location ?? '—'}</span>,
    },
    {
      key: 'seats',
      header: t('training.session.seats'),
      align: 'end',
      // «—» while nothing can hold a seat (T3). Not «0 of 20», which would imply we had counted.
      render: (s) =>
        s.capacity === null
          ? '—'
          : `${toReaderNumeral(s.enrolledCount, locale)} / ${toReaderNumeral(s.capacity, locale)}`,
    },
    {
      key: 'status',
      header: t('training.statusColumn'),
      render: (s) => <SessionStatusBadge status={s.status} />,
    },
    {
      key: 'actions',
      header: '',
      render: (s) => (
        <Can permission="trainingSession.conduct">
          <div className="flex items-center gap-2">
            {ACTIONS[s.status].map((action) => (
              <Button
                key={action}
                size="sm"
                variant={action === 'cancel' ? 'danger' : 'secondary'}
                onClick={() =>
                  action === 'complete'
                    ? setCompleting(s)
                    : setActing({ session: s, action })
                }
              >
                {t(`training.session.action.${action}`)}
              </Button>
            ))}
          </div>
        </Can>
      ),
    },
  ];

  return (
    <PageContainer>
      <PageHeader
        title={t('training.session.title')}
        breadcrumbs={[{ label: t('training.title') }, { label: t('training.session.title') }]}
        actions={
          <Can permission="trainingSession.create">
            <Button onClick={() => setScheduling(true)}>{t('training.session.new')}</Button>
          </Can>
        }
      />

      <div className="space-y-4">
        {/* The shared filter bar: the search as wide as its hint, the status as its name, several
            picks («العرض بتاع الفلتر … يكون مظبوط ع كلام بظبط»). */}
        <FilterBar
          onClear={() => patch({ q: null, status: null, page: null })}
          hasActiveFilters={search !== '' || statuses.length > 0}
        >
          <SearchInput
            value={search}
            onChange={(value) => patch({ q: value === '' ? null : value, page: null })}
            placeholder={t('training.session.searchPlaceholder')}
            className={SEARCH_FITS_TEXT}
          />
          <MultiSelect
            label={t('training.statusColumn')}
            value={statuses}
            onChange={(next) => patch({ status: writeList(next), page: null })}
            options={TRAINING_SESSION_STATUSES.map((s) => ({
              value: s,
              label: t(`training.session.status.${s}`),
            }))}
          />
        </FilterBar>
        <DataTable
          columns={columns}
          rows={data?.items ?? []}
          rowKey={(s) => s.id}
          loading={isLoading}
          error={isError ? error : undefined}
          onRetry={() => void refetch()}
        />
        {data !== undefined && data.meta.totalItems > 0 && (
          <Pagination meta={data.meta} onPageChange={(p) => patch({ page: String(p) })} />
        )}
      </div>

      {scheduling && <ScheduleDialog onClose={() => setScheduling(false)} />}
      {completing !== null && (
        <CompleteSessionDialog session={completing} onClose={() => setCompleting(null)} />
      )}
      {acting !== null && (
        <TransitionDialog
          session={acting.session}
          action={acting.action}
          onClose={() => setActing(null)}
        />
      )}
    </PageContainer>
  );
};
