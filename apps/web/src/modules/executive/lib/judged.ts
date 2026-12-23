// What may be said when nothing is past its limit. «لا يوجد ما تجاوز الحد المسموح» is a claim about
// every figure that has a limit: it is not made while one could not be read, nor before the hour a
// running day's figure is judged at.
import {
  companyFigure,
  executiveFigureKeys,
  type CompanyDepartment,
  type CompanyFigureKey,
  type ExecutiveFiguresDto,
} from '@ecms/contracts';

type Judged = Pick<ExecutiveFiguresDto, 'figures' | 'runningHour'>;

/** Pure: is a figure on the screen still waiting for its hour of the day? */
export const notJudgedYet = ({ figures, runningHour }: Judged): boolean =>
  runningHour !== null &&
  figures.some((figure) => runningHour < (companyFigure(figure.key).alert?.todayFromHour ?? 0));

/**
 * Pure: the figures that have a limit and could not be read. They are named wherever alerts are
 * listed, alerts or none: nothing on the page would say otherwise that one was never looked at.
 */
export const unreadLimits = ({ figures }: Pick<Judged, 'figures'>): readonly CompanyFigureKey[] =>
  figures
    .filter((figure) => companyFigure(figure.key).alert !== undefined && figure.state !== 'ready')
    .map((figure) => figure.key);

/** Pure: was every figure that has a limit held to it? */
export const allJudged = (dto: Judged): boolean =>
  !notJudgedYet(dto) && unreadLimits(dto).length === 0;

/**
 * Pure: the answer, once it is the asked department's. The one before it is kept on hand while
 * another is on its way, and drawn under the new name it would be somebody else's figures. Every
 * department has a figure the company's selection leaves out, so the keys tell the two apart.
 */
export const answerFor = <T extends Pick<ExecutiveFiguresDto, 'figures'>>(
  dto: T | undefined,
  department: CompanyDepartment | undefined,
): T | undefined =>
  dto !== undefined &&
  executiveFigureKeys(department).every((key) => dto.figures.some((figure) => figure.key === key))
    ? dto
    : undefined;
