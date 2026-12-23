// How a company figure is READ on a screen: whose value (one branch's or the company's), written
// how (a percentage, a count, kilos, a sum), and what it is compared with. Pure, so every page and
// the printed brief say the same thing about the same number.
import {
  companyFigure,
  figureLevel,
  figureRate,
  type CompanyFigureBranch,
  type CompanyFigureKey,
  type CompanyFigureLevel,
  type CompanyFigureValue,
  type ExecutiveAlert,
  type ExecutiveFigureDto,
  type ExecutiveFiguresDto,
  type ExecutivePeriod,
  type Locale,
} from '@ecms/contracts';
import { formatAmount, formatNumber, formatPercent, localized } from '../../../shared/lib/format';

export type Translate = (key: string, params?: Record<string, string | number>) => string;

/** A share the reader asks «how many?» of, so its tile leads with the count, not the percentage. */
const COUNTED_SHARES: ReadonlySet<CompanyFigureKey> = new Set([
  'shipmentsDelivered',
  'vehiclesAvailable',
]);

const GRAMS_IN_KILO = 1000;

export const figureOf = (
  dto: Pick<ExecutiveFiguresDto, 'figures'>,
  key: CompanyFigureKey,
): ExecutiveFigureDto | undefined => dto.figures.find((figure) => figure.key === key);

const rowOf = (
  key: CompanyFigureKey,
  rows: readonly CompanyFigureBranch[] | null,
  branchId: string,
): CompanyFigureValue | null => {
  if (rows === null) return null;
  // A branch a register has no row for has none of that thing: zero, or nothing to be a share of.
  return (
    rows.find((row) => row.branchId === branchId) ?? {
      value: 0,
      of: companyFigure(key).unit === 'rate' ? 0 : null,
    }
  );
};

/** One branch's value, or the company's for `''`. Null: the figure is the company's alone. */
export const valueIn = (
  figure: Pick<ExecutiveFigureDto, 'key' | 'total' | 'byBranch'>,
  branchId: string,
): CompanyFigureValue | null =>
  branchId === '' ? figure.total : rowOf(figure.key, figure.byBranch, branchId);

const previousIn = (figure: ExecutiveFigureDto, branchId: string): CompanyFigureValue | null =>
  figure.previous === null
    ? null
    : branchId === ''
      ? figure.previous.total
      : rowOf(figure.key, figure.previous.byBranch, branchId);

/** The branch another branch's work was counted under — «مع المهندسين» — or null. */
export const filedUnder = (figure: ExecutiveFigureDto, branchId: string): string | null =>
  figure.filedUnder.find((link) => link.branchId === branchId)?.into ?? null;

/** What is counted under no branch — a shipment with no car yet — or null where that is nothing. */
export const unplacedIn = (figure: ExecutiveFigureDto): CompanyFigureValue | null => {
  const left = figure.byBranch?.find((row) => row.branchId === null);
  return left === undefined || (left.value === 0 && (left.of ?? 0) === 0) ? null : left;
};

/** The figure itself, in the reader's digits: «91%», «102», «1,842 كجم». */
export const figureText = (
  t: Translate,
  locale: Locale,
  key: CompanyFigureKey,
  value: CompanyFigureValue,
): string => {
  const { unit } = companyFigure(key);
  if (unit === 'rate' && !COUNTED_SHARES.has(key)) return formatPercent(figureRate(value), locale);
  if (unit === 'weight') {
    return t('executive.unit.kilos', {
      value: formatNumber(value.value / GRAMS_IN_KILO, locale, { maximumFractionDigits: 1 }),
    });
  }
  return formatNumber(value.value, locale);
};

/** «418 من 459» — or the count alone, for a figure that is no share. */
export const shareText = (t: Translate, locale: Locale, value: CompanyFigureValue): string =>
  value.of === null
    ? formatNumber(value.value, locale)
    : t('executive.figure.share', {
        value: formatNumber(value.value, locale),
        of: formatNumber(value.of, locale),
      });

/** «مع المهندسين» — what stands in place of a figure that was counted with another branch's. */
export const countedWith = (t: Translate, branch: string | null): string =>
  t('executive.matrix.countedWith', { branch: branch ?? '—' });

export interface FigureView {
  /** Absent while there is nothing to show — hidden from the reader, or not read. */
  value?: string;
  caption?: string;
  level: CompanyFigureLevel | null;
}

/**
 * One figure as a tile says it: its value, then what it is out of and what it was before.
 *
 * What it was before is written as a figure and never as an arrow: «اليوم» is not over, and an
 * arrow pointing down every morning would say the company is failing when it has just opened.
 */
export const figureView = (
  t: Translate,
  locale: Locale,
  figure: ExecutiveFigureDto,
  at: {
    branchId: string;
    period: ExecutivePeriod;
    runningHour: number | null;
    nameOf: (branchId: string | null) => string | null;
  },
): FigureView => {
  if (figure.state !== 'ready') {
    return { caption: t(`executive.figure.${figure.state}`), level: null };
  }
  // Counted with another branch: a zero here would say this one did nothing.
  const into = at.branchId === '' ? null : filedUnder(figure, at.branchId);
  if (into !== null) return { caption: countedWith(t, at.nameOf(into)), level: null };
  const { unit, timing } = companyFigure(figure.key);
  const own = valueIn(figure, at.branchId);
  const value = own ?? figure.total;
  const notes: string[] = [];
  if (own === null) notes.push(t('executive.figure.wholeCompany'));

  if (unit === 'money') {
    const [main, ...others] = figure.money;
    if (main !== undefined) {
      notes.push(main.currency);
      notes.push(...others.map((row) => `${row.currency}: ${formatAmount(row.amount, locale)}`));
    }
    if (notes.length === 0) notes.push(t('executive.figure.now'));
    return {
      value: formatAmount(main?.amount ?? 0, locale),
      caption: notes.join(' · '),
      level: null,
    };
  }

  if (unit === 'rate') {
    if (value.of === null || value.of <= 0) notes.push(t('executive.figure.nothingDue'));
    else if (COUNTED_SHARES.has(figure.key)) {
      notes.push(t('executive.figure.outOf', { of: formatNumber(value.of, locale) }));
    } else notes.push(shareText(t, locale, value));
  }
  const before = previousIn(figure, at.branchId);
  // A share that had nothing due then either says nothing worth a line.
  if (before !== null && !(unit === 'rate' && figureRate(before) === null)) {
    notes.push(
      t(`executive.before.${at.period}`, { value: figureText(t, locale, figure.key, before) }),
    );
  } else if (timing === 'now' && unit !== 'rate') notes.push(t('executive.figure.now'));

  // A count's limit is one branch's: five branches' licences added up would pass it while no branch
  // did, and the tile would be coloured with nothing under it to follow. A share is a share anywhere.
  const judged = unit === 'rate' || at.branchId !== '' || figure.byBranch === null;
  return {
    value: figureText(t, locale, figure.key, value),
    ...(notes.length === 0 ? {} : { caption: notes.join(' · ') }),
    level: judged && own !== null ? figureLevel(figure.key, own, at.runningHour) : null,
  };
};

export const branchNamer =
  (dto: Pick<ExecutiveFiguresDto, 'branches'> | undefined, locale: Locale) =>
  (branchId: string | null): string | null => {
    const found = dto?.branches.find((branch) => branch.id === branchId);
    return found === undefined ? null : localized(found.name, locale);
  };

/** «طنطا: تذاكر دعم فني مفتوحة: 9» — what an alert says, naming its branch unless told not to. */
export const alertText = (
  t: Translate,
  locale: Locale,
  alert: Pick<ExecutiveAlert, 'figure' | 'value'>,
  branchName: string | null,
): string => {
  const { value, of } = alert.value;
  const said = t(`executive.alert.${alert.figure}`, {
    value: formatNumber(value, locale),
    of: formatNumber(of ?? 0, locale),
    rest: formatNumber(Math.max(0, (of ?? 0) - value), locale),
  });
  return branchName === null
    ? said
    : t('executive.alert.inBranch', { branch: branchName, text: said });
};
