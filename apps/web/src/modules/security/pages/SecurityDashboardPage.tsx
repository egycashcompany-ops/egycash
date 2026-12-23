// «لوحة المتابعة والتقارير» — the module dashboard and the owner's seven (SEC-6, design §8, §5.3).
//
// THE SEVEN THE OWNER'S SHEET ASKED FOR, and the module's own answer to «هل فيه حاجة محتاجة
// متابعة النهاردة؟». Those are two different questions and the screen keeps them apart: the
// renewal queues and the two open counts sit at the TOP, because they are somebody's job today;
// the seven reports sit below, because they are a figure to read or print.
//
// FOUR STANDING FIGURES AND THREE OVER THE PERIOD, in two blocks with two headings. «كم رخصة سلاح
// عندنا» is true today and takes no date; «كم زائر» is meaningless without one. One grid under one
// date picker would make the licence counts move when a reader changed the dates — the quickest
// way to make somebody stop believing a dashboard — so the dates are written on the second block
// and nowhere near the first.
//
// «تحت الإصلاح» IS COUNTED NOW and says so on the tile (§9 Q5). It sits in the period block because
// it is one of the equipment report's three numbers, and it carries the one caption on this screen
// that contradicts the heading above it — deliberately, because a machine that left in March and
// is still in a workshop is under repair today whatever period the reader is looking at.
//
// EVERY TILE IS A LINK to the register the figure was counted from, carrying the same period and
// branch. A dashboard number nobody can open is a number nobody can check, and the first question
// anybody asks of a figure is «منين؟».
import { useSearchParams } from 'react-router-dom';
import { type Locale } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { useAppSelector } from '../../../store';
import { PageContainer, PageHeader } from '../../../platform/layout/PageContainer';
import { Card, CardBody } from '../../../shared/ui/Card';
import { FilterBar } from '../../../shared/ui/FilterBar';
import { StatCard } from '../../../shared/ui/StatCard';
import { ErrorState } from '../../../shared/ui/states/ErrorState';
import { Field, Input, Select } from '../../../shared/ui/form';
import {
  AlertIcon,
  BadgeIcon,
  BuildingIcon,
  CalendarIcon,
  ClipboardIcon,
  IdCardIcon,
  InboxIcon,
  ShieldIcon,
  UploadIcon,
  UsersIcon,
  WrenchIcon,
} from '../../../shared/ui/icons';
import { formatNumber, localized } from '../../../shared/lib/format';
import { useRememberedFilters } from '../../../shared/lib/useRememberedFilters';
import { useSecurityBranchOptions, useSecurityReports } from '../api/security-queries';

/** The period and the branch, remembered: a reader who works one branch works it tomorrow too. */
const REMEMBERED_FILTERS = ['from', 'to', 'branch'] as const;

const SectionHeading = ({ children }: { children: string }): JSX.Element => (
  <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
    {children}
  </h2>
);

export const SecurityDashboardPage = (): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((state): Locale => state.locale.locale);
  const [sp, setSp] = useSearchParams();
  useRememberedFilters([sp, setSp], REMEMBERED_FILTERS);

  const from = sp.get('from') ?? '';
  const to = sp.get('to') ?? '';
  const branchId = sp.get('branch') ?? '';

  const patch = (next: Record<string, string>): void => {
    const params = new URLSearchParams(sp);
    for (const [key, value] of Object.entries(next)) {
      if (value === '') params.delete(key);
      else params.set(key, value);
    }
    setSp(params, { replace: true });
  };

  const branches = useSecurityBranchOptions();
  const reports = useSecurityReports({
    ...(from === '' ? {} : { from }),
    ...(to === '' ? {} : { to }),
    ...(branchId === '' ? {} : { branchId }),
  });

  const data = reports.data;

  /**
   * A tile's figure, caption and loading state — spread, not passed one by one.
   *
   * The spread is what `exactOptionalPropertyTypes` requires: a tile with no figure must not be
   * handed `value: undefined`, it must not be handed `value` at all. It is also the honest shape —
   * a skeleton says «coming», a dash says «nothing», and a zero says «none», which are three
   * different claims and only one of them is true at a time. On a failed read the dash stands and
   * the panel above says why; inventing a 0 there would report an empty register.
   */
  const kpi = (
    count: number | undefined,
    caption?: string,
  ): { value?: string; caption?: string; loading: boolean } => {
    if (count === undefined) return { loading: !reports.isError };
    const value = formatNumber(count, locale);
    return caption === undefined ? { value, loading: false } : { value, caption, loading: false };
  };

  /**
   * The period and branch, as a query string for the register a tile opens.
   *
   * The register screens read the same three param names, so a reader who lands there finds the
   * rows the number was counted from rather than the whole log — which is what makes the figure
   * checkable instead of merely clickable.
   */
  const link = (path: string, dated: boolean): string => {
    const params = new URLSearchParams();
    if (branchId !== '') params.set('branch', branchId);
    if (dated && from !== '') params.set('from', from);
    if (dated && to !== '') params.set('to', to);
    const query = params.toString();
    return query === '' ? path : `${path}?${query}`;
  };

  return (
    <PageContainer>
      <PageHeader title={t('security.dashboard.title')} />

      {/* The gap the module home pages keep between their titled sections. */}
      <div className="space-y-8">
        {reports.error !== null && reports.error !== undefined ? (
          <ErrorState error={reports.error} />
        ) : null}

        {/* ── What needs doing today ─────────────────────────────────────────── */}
        <section className="space-y-3" aria-busy={reports.isFetching}>
          <SectionHeading>{t('security.dashboard.needsAttention')}</SectionHeading>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" data-attention="">
            <StatCard
              label={t('security.dashboard.expiringWeaponLicences')}
              icon={CalendarIcon}
              tone={(data?.expiringWeaponLicences ?? 0) > 0 ? 'warning' : 'neutral'}
              {...kpi(data?.expiringWeaponLicences, t('security.dashboard.warnWindow'))}
              to={link('/security/weapon-licenses', false)}
            />
            <StatCard
              label={t('security.dashboard.expiringPractisingLicences')}
              icon={CalendarIcon}
              tone={(data?.expiringPractisingLicences ?? 0) > 0 ? 'warning' : 'neutral'}
              {...kpi(data?.expiringPractisingLicences, t('security.dashboard.warnWindow'))}
              to={link('/security/professional-licences', false)}
            />
            <StatCard
              label={t('security.dashboard.visitorsInside')}
              icon={BuildingIcon}
              tone="brand"
              {...kpi(data?.visitorsInside, t('security.dashboard.rightNow'))}
              to={link('/security/visitors', false)}
            />
            <StatCard
              label={t('security.dashboard.unsettledIncidents')}
              icon={AlertIcon}
              tone={(data?.unsettledIncidents ?? 0) > 0 ? 'danger' : 'neutral'}
              {...kpi(data?.unsettledIncidents, t('security.dashboard.rightNow'))}
              to={link('/security/incidents', false)}
            />
          </div>
        </section>

        {/* ── The four that take no date ──────────────────────────────────────── */}
        <section className="space-y-3">
          <SectionHeading>{t('security.dashboard.standing')}</SectionHeading>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" data-standing="">
            <StatCard
              label={t('security.dashboard.companyWeaponLicences')}
              icon={ShieldIcon}
              {...kpi(data?.companyWeaponLicences)}
              to={link('/security/weapon-licenses', false)}
            />
            <StatCard
              label={t('security.dashboard.personalWeaponLicences')}
              icon={IdCardIcon}
              {...kpi(data?.personalWeaponLicences)}
              to={link('/security/weapon-licenses', false)}
            />
            <StatCard
              label={t('security.dashboard.temporaryPractisingLicences')}
              icon={ClipboardIcon}
              {...kpi(data?.temporaryPractisingLicences)}
              to={link('/security/professional-licences', false)}
            />
            <StatCard
              label={t('security.dashboard.securedPractisingLicences')}
              icon={BadgeIcon}
              {...kpi(data?.securedPractisingLicences)}
              to={link('/security/professional-licences', false)}
            />
          </div>
        </section>

        {/* ── The three that need a period, and the period itself ─────────────── */}
        <section className="space-y-3">
          <SectionHeading>{t('security.dashboard.overPeriod')}</SectionHeading>
          <FilterBar
            onClear={() => patch({ from: '', to: '', branch: '' })}
            hasActiveFilters={from !== '' || to !== '' || branchId !== ''}
          >
            <Field label={t('security.dashboard.from')}>
              <Input
                type="date"
                value={from}
                onChange={(event) => patch({ from: event.target.value })}
              />
            </Field>
            <Field label={t('security.dashboard.to')}>
              <Input
                type="date"
                value={to}
                onChange={(event) => patch({ to: event.target.value })}
              />
            </Field>
            <Select
              value={branchId}
              onChange={(event) => patch({ branch: event.target.value })}
              aria-label={t('security.dashboard.branch')}
            >
              <option value="">{t('security.dashboard.allBranches')}</option>
              {(branches.data ?? []).map((option) => (
                <option key={option.id} value={option.id}>
                  {localized(option.name, locale)}
                </option>
              ))}
            </Select>
          </FilterBar>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5" data-period="">
            <StatCard
              label={t('security.dashboard.incidents')}
              icon={AlertIcon}
              {...kpi(data?.incidents)}
              to={link('/security/incidents', true)}
            />
            <StatCard
              label={t('security.dashboard.visitors')}
              icon={UsersIcon}
              {...kpi(data?.visitors)}
              to={link('/security/visitors', true)}
            />
            <StatCard
              label={t('security.dashboard.equipmentArrivals')}
              icon={InboxIcon}
              tone="success"
              {...kpi(data?.equipment.arrivals)}
              to={link('/security/equipment', true)}
            />
            <StatCard
              label={t('security.dashboard.equipmentExits')}
              icon={UploadIcon}
              tone="brand"
              {...kpi(data?.equipment.exits)}
              to={link('/security/equipment', true)}
            />
            <StatCard
              label={t('security.dashboard.underRepair')}
              icon={WrenchIcon}
              tone="warning"
              // The one tile that contradicts the heading above it, and says so: a machine still in a
              // workshop is under repair today whatever period the reader chose (§9 Q5).
              {...kpi(data?.equipment.underRepair, t('security.dashboard.countedNow'))}
              to={link('/security/equipment', false)}
            />
          </div>
        </section>

        <Card>
          <CardBody>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {t('security.dashboard.provenance')}
            </p>
          </CardBody>
        </Card>
      </div>
    </PageContainer>
  );
};
