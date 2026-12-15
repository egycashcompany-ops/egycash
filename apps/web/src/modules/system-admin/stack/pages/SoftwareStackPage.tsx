// «البرمجيات والإصدارات» — every piece of software ECMS runs on, the version installed, the newest
// release, what is known against it, and how long it is supported.
//
// «عايزك تزود صفحة بالمعلومات دى فى https://ecms.egycash.com.eg/system الإدارة وتعملها Update لو
// حاجة أتغيرت بلوجو كل حاجة جنبها».
//
// Every verdict is the server's (`packages/contracts/src/platform/software-stack.ts`): what is
// installed comes from the build's own manifest and the running servers, so a deploy shows at once;
// what is newest and what is known against it comes from the worker's last check — nightly, after
// a deploy, and on «فحص الآن» — and anything that check did not cover reads «لم يُفحص», never an
// older answer. This page groups, filters and colours; it decides nothing.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  SOFTWARE_CATEGORIES,
  SOFTWARE_RUNS_IN,
  type Locale,
  type SoftwareCategory,
  type SoftwareComponentDto,
  type SoftwareRunsIn,
} from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { useAppSelector } from '../../../../store';
import { Can } from '../../../../platform/rbac/Can';
import { PageContainer, PageHeader } from '../../../../platform/layout/PageContainer';
import { AppVersion } from '../../../../platform/app/AppVersion';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  EmptyState,
  FilterBar,
  SearchInput,
  Select,
  StatStrip,
  StatusBadge,
  type Column,
} from '../../../../shared/ui';
import { ExternalLinkIcon } from '../../../../shared/ui/icons';
import { BOARD_FRAME, BOARD_LIST_FILL } from '../../../../shared/ui/board-scroll';
import { cn } from '../../../../shared/lib/cn';
import { formatBusinessDateTime, localized, toReaderNumeral } from '../../../../shared/lib/format';
import { useRememberedFilters } from '../../../../shared/lib/useRememberedFilters';
import { useRequestStackCheck, useSoftwareStack } from '../api/stack-api';
import {
  RECOMMENDATION_TONE,
  SECURITY_TONE,
  STACK_PROBLEMS,
  SUPPORT_TONE,
  announcementAfter,
  checkInFlight,
  failedSources,
  filterRows,
  groupByCategory,
  isStackProblem,
  ltrIsolate,
  shownTone,
  stackTotals,
  type StackProblem,
} from '../lib/stack-status';
import { AdvisoriesDialog, dayText } from '../components/AdvisoriesDialog';
import { SoftwareLogo } from '../components/SoftwareLogo';

/** Remembered across visits: the four filters. */
const REMEMBERED_FILTERS = ['q', 'category', 'runsIn', 'problems'] as const;

/** A notice above the list: neutral, or amber for «something changed since the last check». */
const NOTICE = {
  neutral:
    'rounded-md border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200',
  warning:
    'rounded-md border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-200',
} as const;

/**
 * Secondary text that says something — «لم تُفحص كل الحزم», «لا يُتتبع», the packages line — in the
 * app's secondary grey, which keeps AA contrast on both themes. The lighter grey is for the «—»
 * placeholder only, which carries nothing to read.
 */
const MUTED = 'text-xs text-slate-500 dark:text-slate-400';
const DASH = 'text-xs text-slate-400 dark:text-slate-500';

const isCategory = (value: string): value is SoftwareCategory =>
  (SOFTWARE_CATEGORIES as readonly string[]).includes(value);
const isRunsIn = (value: string): value is SoftwareRunsIn =>
  (SOFTWARE_RUNS_IN as readonly string[]).includes(value);

export const SoftwareStackPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const search = sp.get('q') ?? '';
  const categoryParam = sp.get('category') ?? '';
  const category = isCategory(categoryParam) ? categoryParam : '';
  const runsInParam = sp.get('runsIn') ?? '';
  const runsIn = isRunsIn(runsInParam) ? runsInParam : '';
  const problemsParam = sp.get('problems') ?? '';
  const problems = isStackProblem(problemsParam) ? problemsParam : '';

  const patch = (updates: Record<string, string | null>): void => {
    const next = new URLSearchParams(sp);
    for (const [key, value] of Object.entries(updates)) {
      if (value === null || value === '') next.delete(key);
      else next.set(key, value);
    }
    setSp(next, { replace: true });
  };

  const { data, isLoading, isError, error, refetch } = useSoftwareStack();
  const check = useRequestStackCheck();
  // The server's word on whether a check is waiting or running — what the announcement follows.
  // The button is also busy while «فحص الآن» is on its way, which says nothing about a check: the
  // request may be refused (one already running, the hourly limit, the task paused) or fail.
  const serverInFlight = checkInFlight(data);
  const inFlight = serverInFlight || check.isPending;

  // «اكتمل الفحص» for a screen reader, once per check this page followed to its end — cleared
  // when the next one starts, so every completion is a change the live region reads out.
  const [announcement, setAnnouncement] = useState('');
  const wasInFlight = useRef(false);
  useEffect(() => {
    // Read before it is overwritten: React may run the updater below only at the next render.
    const was = wasInFlight.current;
    wasInFlight.current = serverInFlight;
    const finished = t('systemAdmin.stack.checkFinished');
    setAnnouncement((current) => announcementAfter(was, serverInFlight, current, finished));
  }, [serverInFlight, t]);

  const [advisoriesOf, setAdvisoriesOf] = useState<string | null>(null);

  const rows = useMemo(() => data?.components ?? [], [data]);
  const groups = useMemo(
    () => groupByCategory(filterRows(rows, { q: search, category, runsIn, problems })),
    [rows, search, category, runsIn, problems],
  );
  const totals = data === undefined ? undefined : stackTotals(rows);
  const failed = failedSources(data);
  const filtered = search !== '' || category !== '' || runsIn !== '' || problems !== '';

  /** A figure that is also a view of the list below: pressing it shows those rows, again clears. */
  const tile = (
    key: 'components' | 'securityUpdate' | 'support' | 'major' | 'notChecked',
    problem: StackProblem | '',
    count: number | undefined,
  ) => ({
    key,
    label: t(`systemAdmin.stack.totals.${key}`),
    ...(count === undefined ? {} : { value: toReaderNumeral(count, locale) }),
    loading: isLoading,
    // «All components» is a way back to the whole list, not a view of its own.
    active: problem !== '' && problems === problem,
    onClick: () => patch({ problems: problems === problem ? null : problem }),
  });

  const statItems = [
    tile('components', '', totals?.components),
    tile('securityUpdate', 'security', totals?.security),
    tile('support', 'support', totals?.support),
    tile('major', 'outdated', totals?.outdated),
    tile('notChecked', 'notChecked', totals?.notChecked),
  ];

  const version = (value: string | null): JSX.Element =>
    value === null ? (
      <span className={DASH}>—</span>
    ) : (
      // A version keeps its own digits whatever the reader chose (`format.ts`), left to right.
      <bdi dir="ltr" className="font-mono text-xs tabular-nums text-slate-800 dark:text-slate-100">
        {value}
      </bdi>
    );

  const columns: Column<SoftwareComponentDto>[] = [
    {
      key: 'logo',
      header: t('systemAdmin.stack.columns.logo'),
      headerNode: <span className="sr-only">{t('systemAdmin.stack.columns.logo')}</span>,
      headerClassName: 'w-[4%]',
      render: (row) => (
        <SoftwareLogo logoKey={row.logoKey} name={row.name} category={row.category} />
      ),
    },
    {
      key: 'name',
      header: t('systemAdmin.stack.columns.name'),
      headerClassName: 'w-[17%]',
      render: (row) => {
        const others = row.installed.others;
        return (
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <bdi className="font-medium text-slate-800 dark:text-slate-100">{row.name}</bdi>
              {row.homepage.startsWith('https://') && (
                <a
                  href={row.homepage}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={t('systemAdmin.stack.homepage')}
                  className="shrink-0 rounded text-slate-400 hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600/30 dark:hover:text-brand-300"
                >
                  <ExternalLinkIcon className="h-3.5 w-3.5" />
                  <span className="sr-only">
                    {t('systemAdmin.stack.homepage')} {t('systemAdmin.stack.advisories.newTab')}
                  </span>
                </a>
              )}
            </div>
            {/* Wraps rather than truncates: in the table's auto layout a no-wrap line sets the
                column's least width, so «truncate» never clipped — it widened the column instead
                (ten @tiptap/* names made it 1,500 px). Wrapped, every name stays readable, on a
                phone too, and the columns keep their widths across the cards. */}
            {row.packages.length > 0 && (
              <p className="whitespace-normal break-words font-mono text-[11px] text-slate-500 dark:text-slate-400">
                <bdi dir="ltr">{row.packages.join(' · ')}</bdi>
              </p>
            )}
            {(row.devOnly || row.configured === false || others.length > 0) && (
              <div className="mt-1 flex flex-wrap gap-1">
                {row.devOnly && (
                  <Badge size="sm" tone="neutral">
                    {t('systemAdmin.stack.devOnly')}
                  </Badge>
                )}
                {row.configured === false && (
                  <Badge size="sm" tone="neutral">
                    {t('systemAdmin.stack.notConfigured')}
                  </Badge>
                )}
                {others.length > 0 && (
                  <span
                    title={ltrIsolate(
                      others
                        .map((other) => `${other.version} (${other.via.join(', ')})`)
                        .join(' · '),
                    )}
                  >
                    <Badge size="sm" tone="neutral">
                      {t('systemAdmin.stack.others', {
                        versions: ltrIsolate(others.map((other) => other.version).join(', ')),
                      })}
                    </Badge>
                  </span>
                )}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'installed',
      header: t('systemAdmin.stack.columns.installed'),
      headerClassName: 'w-[9%]',
      render: (row) => (
        <span
          title={[
            t(`systemAdmin.stack.versionSource.${row.installed.source}`),
            row.installed.declared === null
              ? null
              : t('systemAdmin.stack.declared', { range: ltrIsolate(row.installed.declared) }),
          ]
            .filter((part) => part !== null)
            .join(' · ')}
        >
          {version(row.installed.version)}
        </span>
      ),
    },
    {
      key: 'latest',
      header: t('systemAdmin.stack.columns.latest'),
      headerClassName: 'w-[9%]',
      render: (row) =>
        row.latest.status === 'notChecked' ? (
          <Badge size="sm" tone="neutral">
            {t('systemAdmin.stack.notChecked')}
          </Badge>
        ) : row.latest.status === 'notTracked' ? (
          <span className={DASH} title={t('systemAdmin.stack.recommendation.notTracked')}>
            —
          </span>
        ) : (
          version(row.latest.version)
        ),
    },
    {
      key: 'purpose',
      header: t('systemAdmin.stack.columns.purpose'),
      headerClassName: 'w-[19%]',
      className: 'whitespace-normal',
      // The catalog's sentence, from the API's answer (not the always-loaded translations: the
      // list is behind `softwareStack.view`). Never clipped — on a phone or from the keyboard there
      // is no tooltip to read the rest in, and «what it is used for» is what the page is for.
      render: (row) => (
        <p className="min-w-[12rem] text-xs text-slate-600 dark:text-slate-300">
          {localized(row.purpose, locale)}
        </p>
      ),
    },
    {
      key: 'runsIn',
      header: t('systemAdmin.stack.columns.runsIn'),
      headerClassName: 'w-[10%]',
      render: (row) => (
        <div className="flex flex-wrap gap-1">
          {row.runsIn.map((place) => (
            <Badge key={place} size="sm" tone="neutral">
              {t(`systemAdmin.stack.runsIn.${place}`)}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      key: 'security',
      header: t('systemAdmin.stack.columns.security'),
      headerClassName: 'w-[11%]',
      render: (row) => {
        const { status, advisories, waivedUntil, complete } = row.security;
        const badge = (
          <StatusBadge
            tone={shownTone(SECURITY_TONE[status], row)}
            label={
              status === 'waived'
                ? t('systemAdmin.stack.security.waived', {
                    date: waivedUntil === null ? '—' : dayText(waivedUntil, locale),
                  })
                : t(`systemAdmin.stack.security.${status}`)
            }
          />
        );
        return (
          <div>
            {advisories.length === 0 ? (
              badge
            ) : (
              <button
                type="button"
                onClick={() => setAdvisoriesOf(row.id)}
                title={t('systemAdmin.stack.securityCount', { count: advisories.length })}
                aria-haspopup="dialog"
                className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600/30"
              >
                {badge}
              </button>
            )}
            {!complete && status !== 'notChecked' && status !== 'notApplicable' && (
              <p className={cn(MUTED, 'mt-1')}>{t('systemAdmin.stack.incomplete')}</p>
            )}
          </div>
        );
      },
    },
    {
      key: 'support',
      header: t('systemAdmin.stack.columns.support'),
      headerClassName: 'w-[11%]',
      render: (row) => {
        const { status, until } = row.support;
        if (status === 'notTracked') {
          return <span className={MUTED}>{t('systemAdmin.stack.support.notTracked')}</span>;
        }
        return (
          <div>
            <StatusBadge
              tone={shownTone(SUPPORT_TONE[status], row)}
              label={t(`systemAdmin.stack.support.${status}`)}
            />
            {status !== 'notChecked' && (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {until === null ? t('systemAdmin.stack.supportNoDate') : dayText(until, locale)}
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: 'recommendation',
      header: t('systemAdmin.stack.columns.recommendation'),
      headerClassName: 'w-[10%]',
      render: (row) => (
        <StatusBadge
          tone={shownTone(RECOMMENDATION_TONE[row.recommendation], row)}
          label={t(`systemAdmin.stack.recommendation.${row.recommendation}`)}
        />
      ),
    },
  ];

  const lastLine = ((): string | null => {
    if (data === undefined) return null;
    const { requestedAt, running, lastFinishedAt } = data.check;
    if (requestedAt !== null) {
      return t('systemAdmin.stack.checkRequested', {
        time: formatBusinessDateTime(requestedAt, locale),
      });
    }
    if (running) return t('systemAdmin.stack.checking');
    return lastFinishedAt === null
      ? t('systemAdmin.stack.neverChecked')
      : t('systemAdmin.stack.lastChecked', {
          time: formatBusinessDateTime(lastFinishedAt, locale),
        });
  })();

  return (
    <PageContainer fullHeight>
      {/* The board frame (`shared/ui/board-scroll.ts`): on a computer the title, the figures and
          the filters keep their place, and only the groups scroll. */}
      <div className={BOARD_FRAME}>
        <PageHeader
          title={t('systemAdmin.stack.title')}
          breadcrumbs={[
            { label: t('systemAdmin.module.title') },
            { label: t('systemAdmin.stack.title') },
          ]}
          aside={
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {lastLine !== null && (
                <p className="text-xs text-slate-500 dark:text-slate-400">{lastLine}</p>
              )}
              <AppVersion />
            </div>
          }
          actions={
            <Can permission="softwareStack.check">
              <Button
                size="sm"
                loading={inFlight}
                aria-busy={inFlight}
                onClick={() => check.mutate()}
              >
                {inFlight ? t('systemAdmin.stack.checking') : t('systemAdmin.stack.checkNow')}
              </Button>
            </Can>
          }
          toolbar={
            <FilterBar
              hasActiveFilters={filtered}
              onClear={() => setSp(new URLSearchParams(), { replace: true })}
            >
              <SearchInput
                value={search}
                onChange={(value) => patch({ q: value || null })}
                placeholder={t('systemAdmin.stack.filters.searchPlaceholder')}
                ariaLabel={t('systemAdmin.stack.filters.searchPlaceholder')}
              />
              <Select
                value={category}
                onChange={(event) => patch({ category: event.target.value || null })}
                aria-label={t('systemAdmin.stack.filters.category')}
              >
                <option value="">{t('systemAdmin.stack.filters.anyCategory')}</option>
                {SOFTWARE_CATEGORIES.map((value) => (
                  <option key={value} value={value}>
                    {t(`systemAdmin.stack.category.${value}`)}
                  </option>
                ))}
              </Select>
              <Select
                value={runsIn}
                onChange={(event) => patch({ runsIn: event.target.value || null })}
                aria-label={t('systemAdmin.stack.columns.runsIn')}
              >
                <option value="">{t('systemAdmin.stack.filters.anyRunsIn')}</option>
                {SOFTWARE_RUNS_IN.map((value) => (
                  <option key={value} value={value}>
                    {t(`systemAdmin.stack.runsIn.${value}`)}
                  </option>
                ))}
              </Select>
              <Select
                value={problems}
                onChange={(event) => patch({ problems: event.target.value || null })}
                aria-label={t('systemAdmin.stack.filters.problemsLabel')}
              >
                <option value="">{t('systemAdmin.stack.filters.problems.all')}</option>
                {STACK_PROBLEMS.map((value) => (
                  <option key={value} value={value}>
                    {t(`systemAdmin.stack.filters.problems.${value}`)}
                  </option>
                ))}
              </Select>
            </FilterBar>
          }
        />

        {/* «اضغط «فحص الآن»» only for whoever has the button: a reader who may only view is not
            told to press something that is not there. */}
        {data !== undefined && data.check.lastFinishedAt === null && !inFlight && (
          <p role="status" className={NOTICE.neutral}>
            {t('systemAdmin.stack.empty')}
            <Can permission="softwareStack.check"> {t('systemAdmin.stack.pressCheckNow')}</Can>
          </p>
        )}
        {data !== undefined &&
          data.check.stale &&
          data.check.lastFinishedAt !== null &&
          !inFlight && (
            <p role="status" className={NOTICE.warning}>
              {t('systemAdmin.stack.stale')}
              <Can permission="softwareStack.check"> {t('systemAdmin.stack.pressCheckNow')}</Can>
            </p>
          )}
        {failed.length > 0 && (
          <p role="status" className={NOTICE.warning}>
            {t('systemAdmin.stack.sourceFailed', {
              sources: failed
                .map((source) => t(`systemAdmin.stack.source.${source}`))
                .join(locale === 'ar' ? '، ' : ', '),
            })}
          </p>
        )}
        <div role="status" aria-live="polite" className="sr-only">
          {announcement}
        </div>

        <StatStrip items={statItems} columns={5} />

        <div className={cn(BOARD_LIST_FILL, 'space-y-4')}>
          {data === undefined ? (
            // The first load and its failure, in the table's own skeleton and error states.
            <Card className="overflow-hidden">
              <DataTable
                columns={columns}
                rows={[]}
                rowKey={(row) => row.id}
                loading={isLoading}
                error={isError ? error : undefined}
                onRetry={() => void refetch()}
                embedded
                dense
                minColumnWidth={6}
              />
            </Card>
          ) : groups.length === 0 ? (
            <EmptyState title={t('systemAdmin.stack.noMatches')} />
          ) : (
            groups.map((group) => (
              <section
                key={group.category}
                aria-label={t(`systemAdmin.stack.category.${group.category}`)}
              >
                <Card className="overflow-hidden">
                  <CardHeader
                    title={t(`systemAdmin.stack.category.${group.category}`)}
                    actions={
                      <Badge size="sm" tone="neutral">
                        {toReaderNumeral(group.rows.length, locale)}
                      </Badge>
                    }
                  />
                  <CardBody padded={false}>
                    {/* A wide table scrolls inside its card; the page never scrolls sideways. */}
                    <DataTable
                      columns={columns}
                      rows={group.rows}
                      rowKey={(row) => row.id}
                      embedded
                      dense
                      hoverable
                      minColumnWidth={6}
                    />
                  </CardBody>
                </Card>
              </section>
            ))
          )}
        </div>
      </div>

      <AdvisoriesDialog
        row={data?.components.find((row) => row.id === advisoriesOf) ?? null}
        onClose={() => setAdvisoriesOf(null)}
      />
    </PageContainer>
  );
};
