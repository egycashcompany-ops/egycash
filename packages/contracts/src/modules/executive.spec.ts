import { describe, expect, it } from 'vitest';
import { type CompanyFigureBranch, type CompanyFigureKey } from '../platform/company-figures.js';
import {
  DecideExecutiveDecisionSchema,
  executiveAlerts,
  type ExecutiveFigureDto,
} from './executive.js';

const figure = (
  key: CompanyFigureKey,
  byBranch: CompanyFigureBranch[] | null,
  more: Partial<ExecutiveFigureDto> = {},
): ExecutiveFigureDto => ({
  key,
  state: 'ready',
  total: { value: 0, of: null },
  byBranch,
  money: [],
  filedUnder: [],
  previous: null,
  ...more,
});

describe('executiveAlerts', () => {
  it('names each branch past a limit, worst first, and marks what is being followed', () => {
    const alerts = executiveAlerts({
      runningHour: null,
      followed: [{ figure: 'itTicketsOpen', branchId: 'tanta' }],
      figures: [
        figure('itTicketsOpen', [
          { branchId: 'tanta', value: 9, of: null },
          { branchId: 'cairo', value: 1, of: null },
        ]),
        figure('shipmentsDelivered', [
          { branchId: 'tanta', value: 65, of: 100 },
          { branchId: 'cairo', value: 20, of: 100 },
        ]),
      ],
    });
    expect(alerts.map((a) => [a.figure, a.branchId, a.level, a.followed])).toEqual([
      ['shipmentsDelivered', 'cairo', 'critical', false],
      ['shipmentsDelivered', 'tanta', 'warn', false],
      ['itTicketsOpen', 'tanta', 'warn', true],
    ]);
  });

  it('leaves out what no branch owns and what could not be read', () => {
    expect(
      executiveAlerts({
        runningHour: null,
        followed: [],
        figures: [
          figure('itTicketsOpen', [{ branchId: null, value: 50, of: null }]),
          figure('shipmentsDelivered', [{ branchId: 'cairo', value: 0, of: 10 }], {
            state: 'unavailable',
          }),
        ],
      }),
    ).toEqual([]);
  });

  it('does not call the morning a failure', () => {
    const source = {
      followed: [],
      figures: [figure('shipmentsDelivered', [{ branchId: 'cairo', value: 0, of: 10 }])],
    };
    expect(executiveAlerts({ ...source, runningHour: 9 })).toEqual([]);
    expect(executiveAlerts({ ...source, runningHour: 17 })).toHaveLength(1);
  });
});

describe('DecideExecutiveDecisionSchema', () => {
  it('asks a rejection for its reason, and an approval for none', () => {
    const parse = (input: unknown) => DecideExecutiveDecisionSchema.safeParse(input).success;
    expect(parse({ decision: 'approved', version: 0 })).toBe(true);
    expect(parse({ decision: 'rejected', version: 0 })).toBe(false);
    expect(parse({ decision: 'rejected', comment: '  ', version: 0 })).toBe(false);
    expect(parse({ decision: 'rejected', comment: 'ليس الآن', version: 0 })).toBe(true);
  });
});
