// The company's figures for one period (docs/12-planning/executive-module-design.md §4). This
// module computes none of them: it asks `platform/company-figures`, which asks each owner.
import {
  EXECUTIVE_CHART_DAYS,
  EXECUTIVE_PERIOD_DAYS,
  addDaysYmd,
  cairoYmd,
  companyFigure,
  executiveFigureKeys,
  isGuardedFigure,
  type CompanyFigureKey,
  type ExecutiveFigureDto,
  type ExecutiveFiguresDto,
  type ExecutiveFiguresQuery,
  type ExecutiveShipmentTrendDto,
} from '@ecms/contracts';
import {
  collectCompanyFigureSeries,
  collectCompanyFigures,
  type CompanyFigures,
  type CompanyFiguresWindow,
} from '../../../platform/company-figures';
import { branchRepository } from '../../../platform/organization';
import { hasPermission, type AuthContext } from '../../../shared/types';
import { executiveFollowUpService } from '../follow-ups/follow-up.service';

const MONEY = 'executiveOverview.viewMoney';

const cairoHour = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Africa/Cairo',
  hour: 'numeric',
  hourCycle: 'h23',
});

/** Pure: the period's days, and the equal span that ends the day before it. */
export const periodWindows = (
  period: ExecutiveFiguresQuery['period'],
  now: Date,
): { current: CompanyFiguresWindow; previous: CompanyFiguresWindow } => {
  const days = EXECUTIVE_PERIOD_DAYS[period];
  const to = cairoYmd(now);
  const from = addDaysYmd(to, 1 - days);
  return {
    current: { from, to, now },
    previous: { from: addDaysYmd(from, -days), to: addDaysYmd(from, -1), now },
  };
};

/** Pure: one figure as the reader may see it. A guarded one is blanked here, not on the screen. */
export const toFigureDto = (
  key: CompanyFigureKey,
  current: CompanyFigures,
  previous: CompanyFigures,
  seesMoney: boolean,
): ExecutiveFigureDto => {
  const blank = {
    key,
    total: { value: 0, of: null },
    byBranch: null,
    money: [],
    filedUnder: [],
    previous: null,
  };
  if (isGuardedFigure(key) && !seesMoney) return { ...blank, state: 'hidden' };
  const reading = current.readings.get(key);
  if (reading === undefined) return { ...blank, state: 'unavailable' };
  const before = previous.readings.get(key);
  return {
    ...reading,
    state: 'ready',
    previous: before === undefined ? null : { total: before.total, byBranch: before.byBranch },
  };
};

/** The company's branches as they are now, and any other one a figure still speaks of. */
const branchesOf = async (
  figures: readonly ExecutiveFigureDto[],
): Promise<ExecutiveFiguresDto['branches']> => {
  const spokenOf = new Set(
    figures.flatMap((figure) =>
      (figure.byBranch ?? []).flatMap((row) =>
        row.branchId !== null && (row.value > 0 || (row.of ?? 0) > 0) ? [row.branchId] : [],
      ),
    ),
  );
  return (await branchRepository.listAll())
    .filter((branch) => branch.status === 'active' || spokenOf.has(String(branch._id)))
    .map((branch) => ({ id: String(branch._id), name: branch.name }));
};

export const executiveFiguresService = {
  async figures(query: ExecutiveFiguresQuery, ctx: AuthContext): Promise<ExecutiveFiguresDto> {
    const now = new Date();
    const { current, previous } = periodWindows(query.period, now);
    const keys = executiveFigureKeys(query.department);
    const seesMoney = hasPermission(ctx, MONEY);
    const readable = keys.filter((key) => seesMoney || !isGuardedFigure(key));
    const [figures, before, followed] = await Promise.all([
      collectCompanyFigures(current, readable),
      collectCompanyFigures(
        previous,
        readable.filter((key) => companyFigure(key).timing === 'period'),
      ),
      executiveFollowUpService.alertsBeingFollowed(),
    ]);
    const dtos = keys.map((key) => toFigureDto(key, figures, before, seesMoney));
    return {
      period: query.period,
      from: current.from,
      to: current.to,
      asOf: now.toISOString(),
      runningHour: query.period === 'day' ? Number(cairoHour.format(now)) : null,
      branches: await branchesOf(dtos),
      figures: dtos,
      followed,
    };
  },

  async shipmentTrend(): Promise<ExecutiveShipmentTrendDto> {
    const now = new Date();
    const to = cairoYmd(now);
    return {
      days: await collectCompanyFigureSeries('shipmentsDelivered', {
        from: addDaysYmd(to, 1 - EXECUTIVE_CHART_DAYS),
        to,
        now,
      }),
    };
  },
};
