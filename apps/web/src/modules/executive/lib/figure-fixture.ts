// The company as the module's specs read it: two branches, and one figure at a time. Not shipped —
// only specs import it.
import {
  type CompanyFigureBranch,
  type CompanyFigureKey,
  type ExecutiveFigureDto,
  type ExecutiveFiguresDto,
} from '@ecms/contracts';

export const figureOfBranches = (
  key: CompanyFigureKey,
  byBranch: CompanyFigureBranch[] | null,
  more: Partial<ExecutiveFigureDto> = {},
): ExecutiveFigureDto => ({
  key,
  state: 'ready',
  total: {
    value: (byBranch ?? []).reduce((sum, row) => sum + row.value, 0),
    of: (byBranch ?? []).some((row) => row.of !== null)
      ? (byBranch ?? []).reduce((sum, row) => sum + (row.of ?? 0), 0)
      : null,
  },
  byBranch,
  money: [],
  filedUnder: [],
  previous: null,
  ...more,
});

export const companyOf = (
  figures: ExecutiveFigureDto[],
  more: Partial<ExecutiveFiguresDto> = {},
): ExecutiveFiguresDto => ({
  period: 'day',
  from: '2026-12-23',
  to: '2026-12-23',
  asOf: '2026-12-23T15:00:00.000Z',
  runningHour: null,
  branches: [
    { id: 'cairo', name: { ar: 'القاهرة', en: 'Cairo' } },
    { id: 'tanta', name: { ar: 'طنطا', en: 'Tanta' } },
  ],
  figures,
  followed: [],
  ...more,
});
