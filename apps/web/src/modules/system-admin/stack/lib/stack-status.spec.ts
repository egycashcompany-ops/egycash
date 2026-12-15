// «البرمجيات والإصدارات» — how the page reads the server's verdicts: the tone of each badge, which
// rows are a problem, and how the list is filtered and grouped. The verdicts themselves are the
// API's and are tested there.
import { describe, expect, it } from 'vitest';
import {
  SOFTWARE_CATEGORIES,
  SOFTWARE_RECOMMENDATIONS,
  SOFTWARE_SECURITY_STATUSES,
  SOFTWARE_SUPPORT_STATUSES,
  type SoftwareAdvisoryDto,
  type SoftwareComponentDto,
  type SoftwareStackDto,
} from '@ecms/contracts';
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
  hasProblem,
  isDormant,
  isStackProblem,
  ltrIsolate,
  shownTone,
  sortAdvisories,
  stackTotals,
} from './stack-status';

const row = (over: Partial<SoftwareComponentDto> = {}): SoftwareComponentDto => ({
  id: 'express',
  name: 'Express',
  purpose: {
    en: 'The HTTP server behind every API route.',
    ar: 'خادم HTTP الذي تمر به كل مسارات الواجهة البرمجية.',
  },
  kind: 'npm',
  category: 'server',
  runsIn: ['api'],
  logoKey: 'express',
  homepage: 'https://expressjs.com',
  packages: ['express', '@types/express'],
  devOnly: false,
  optional: null,
  configured: null,
  installed: { version: '4.22.3', source: 'lockfile', declared: '^4.22.3', others: [] },
  latest: { version: '4.22.3', status: 'checked' },
  deprecated: false,
  security: { status: 'none', advisories: [], waivedUntil: null, complete: true },
  support: { status: 'notTracked', until: null, cycle: null },
  recommendation: 'upToDate',
  ...over,
});

const advisory = (over: Partial<SoftwareAdvisoryDto> = {}): SoftwareAdvisoryDto => ({
  id: 'GHSA-aaaa-bbbb-cccc',
  aliases: [],
  ecosystem: 'npm',
  package: 'qs',
  version: '6.16.0',
  severity: 'moderate',
  title: 'qs stringify',
  url: null,
  fixedIn: ['6.16.3'],
  path: 'transitive',
  waivedUntil: null,
  ...over,
});

const dto = (check: Partial<SoftwareStackDto['check']> = {}): SoftwareStackDto => ({
  appVersion: '2.2.0',
  manifestHash: 'abc',
  generatedAt: '2026-12-14T10:00:00.000Z',
  check: {
    lastStartedAt: null,
    lastFinishedAt: null,
    requestedAt: null,
    running: false,
    stale: false,
    sources: null,
    ...check,
  },
  components: [],
});

describe('every status the contract declares has a tone', () => {
  it('covers the security, support and recommendation vocabularies exactly', () => {
    expect(Object.keys(SECURITY_TONE).sort()).toEqual([...SOFTWARE_SECURITY_STATUSES].sort());
    expect(Object.keys(SUPPORT_TONE).sort()).toEqual([...SOFTWARE_SUPPORT_STATUSES].sort());
    expect(Object.keys(RECOMMENDATION_TONE).sort()).toEqual([...SOFTWARE_RECOMMENDATIONS].sort());
  });

  it('reads an advisory nobody rated as a warning, never as information', () => {
    expect(SECURITY_TONE.unrated).toBe('warning');
    expect(SECURITY_TONE.critical).toBe('danger');
    expect(SECURITY_TONE.high).toBe('danger');
    expect(RECOMMENDATION_TONE.securityUpdate).toBe('danger');
    expect(SUPPORT_TONE.ended).toBe('danger');
  });

  it('keeps «not checked» and the like neutral, never green', () => {
    for (const status of ['waived', 'notChecked', 'notApplicable'] as const) {
      expect(SECURITY_TONE[status]).toBe('neutral');
    }
    for (const status of ['notChecked', 'notReported', 'notTracked', 'managed'] as const) {
      expect(RECOMMENDATION_TONE[status]).toBe('neutral');
    }
  });
});

describe('a badge’s tone, for this row', () => {
  it('caps a development tool at a warning: it is not shipped', () => {
    expect(shownTone('danger', row({ devOnly: true }))).toBe('warning');
    expect(shownTone('success', row({ devOnly: true }))).toBe('success');
    expect(shownTone('danger', row())).toBe('danger');
  });

  it('draws an optional component this deployment does not use in neutral', () => {
    const ocr = row({ optional: 'ocr', configured: false });
    expect(isDormant(ocr)).toBe(true);
    expect(shownTone('danger', ocr)).toBe('neutral');
    // Unknown is not «off»: Chromium before the first check still shows what it has.
    expect(isDormant(row({ optional: 'chromium', configured: null }))).toBe(false);
    expect(isDormant(row({ optional: 'ocr', configured: true }))).toBe(false);
  });
});

describe('which rows are a problem', () => {
  const vulnerable = row({
    security: {
      status: 'moderate',
      advisories: [advisory()],
      waivedUntil: null,
      complete: true,
    },
    recommendation: 'securityUpdate',
  });

  it('counts an active advisory as a security problem, and a waived one not', () => {
    expect(hasProblem(vulnerable, 'security')).toBe(true);
    const waived = row({
      security: {
        status: 'waived',
        advisories: [advisory({ waivedUntil: '2027-01-01' })],
        waivedUntil: '2027-01-01',
        complete: true,
      },
    });
    expect(hasProblem(waived, 'security')).toBe(false);
    expect(hasProblem(row({ security: { ...row().security, status: 'low' } }), 'security')).toBe(
      true,
    );
  });

  it('counts support ending or ended, and a version its authors withdrew, as a support problem', () => {
    expect(
      hasProblem(
        row({ support: { status: 'endingSoon', until: '2027-04-30', cycle: '22' } }),
        'support',
      ),
    ).toBe(true);
    expect(
      hasProblem(
        row({ support: { status: 'ended', until: '2026-01-01', cycle: '18' } }),
        'support',
      ),
    ).toBe(true);
    expect(hasProblem(row({ deprecated: true }), 'support')).toBe(true);
    expect(
      hasProblem(row({ support: { status: 'supported', until: null, cycle: '8.0' } }), 'support'),
    ).toBe(false);
  });

  it('counts a newer major version as outdated, and a patch or a minor not', () => {
    expect(hasProblem(row({ recommendation: 'major' }), 'outdated')).toBe(true);
    expect(hasProblem(row({ recommendation: 'minor' }), 'outdated')).toBe(false);
    expect(hasProblem(row({ recommendation: 'patch' }), 'outdated')).toBe(false);
  });

  it('counts anything the last check did not cover as not checked', () => {
    expect(hasProblem(row({ latest: { version: null, status: 'notChecked' } }), 'notChecked')).toBe(
      true,
    );
    expect(
      hasProblem(row({ security: { ...vulnerable.security, complete: false } }), 'notChecked'),
    ).toBe(true);
    expect(
      hasProblem(
        row({ support: { status: 'notChecked', until: null, cycle: null } }),
        'notChecked',
      ),
    ).toBe(true);
    // A runtime has no advisory source at all: that is not «not checked».
    expect(
      hasProblem(
        row({
          security: { status: 'notApplicable', advisories: [], waivedUntil: null, complete: false },
        }),
        'notChecked',
      ),
    ).toBe(false);
    expect(hasProblem(row(), 'notChecked')).toBe(false);
  });

  it('makes «only problems» the first three kinds, not «not checked»', () => {
    expect(hasProblem(vulnerable, 'any')).toBe(true);
    expect(hasProblem(row({ recommendation: 'major' }), 'any')).toBe(true);
    expect(hasProblem(row({ latest: { version: null, status: 'notChecked' } }), 'any')).toBe(false);
    expect(hasProblem(row(), 'any')).toBe(false);
  });

  it('finds no problem at all in an optional component this deployment does not use', () => {
    const dormant = { ...vulnerable, optional: 'ocr' as const, configured: false };
    for (const kind of STACK_PROBLEMS) expect(hasProblem(dormant, kind), kind).toBe(false);
  });

  it('reads only the declared problem filters from the address', () => {
    for (const kind of STACK_PROBLEMS) expect(isStackProblem(kind)).toBe(true);
    expect(isStackProblem('')).toBe(false);
    expect(isStackProblem('everything')).toBe(false);
  });

  it('counts the figures over the whole list, as the filters do', () => {
    const rows = [
      vulnerable,
      row({ id: 'react', recommendation: 'major' }),
      row({ id: 'node', support: { status: 'endingSoon', until: '2027-04-30', cycle: '22' } }),
      row({ id: 'pillow', latest: { version: null, status: 'notChecked' } }),
      row({ id: 'zod' }),
    ];
    expect(stackTotals(rows)).toEqual({
      components: 5,
      security: 1,
      support: 1,
      outdated: 1,
      notChecked: 1,
    });
  });
});

describe('filters and groups', () => {
  const rows = [
    row(),
    row({
      id: 'react',
      name: 'React',
      category: 'ui',
      runsIn: ['web'],
      packages: ['react', 'react-dom'],
    }),
    row({ id: 'axios', name: 'axios', category: 'server', packages: ['axios'] }),
    row({
      id: 'vitest',
      name: 'Vitest',
      category: 'build',
      runsIn: ['dev', 'ci'],
      packages: ['vitest'],
    }),
    row({ id: 'nodejs', name: 'Node.js', kind: 'runtime', category: 'runtime', packages: [] }),
  ];
  const none = { q: '', category: '', runsIn: '', problems: '' } as const;

  it('searches the name, the id and every package name', () => {
    expect(filterRows(rows, { ...none, q: 'react-dom' }).map((r) => r.id)).toEqual(['react']);
    expect(filterRows(rows, { ...none, q: '  NODE.JS ' }).map((r) => r.id)).toEqual(['nodejs']);
    expect(filterRows(rows, { ...none, q: '@types/express' }).map((r) => r.id)).toEqual([
      'express',
    ]);
  });

  it('filters by category, by where it runs, and by problem', () => {
    expect(filterRows(rows, { ...none, category: 'server' }).map((r) => r.id)).toEqual([
      'express',
      'axios',
    ]);
    expect(filterRows(rows, { ...none, runsIn: 'ci' }).map((r) => r.id)).toEqual(['vitest']);
    expect(filterRows(rows, { ...none, problems: 'any' })).toEqual([]);
  });

  it('groups in the contract’s category order, each group by name whatever its case', () => {
    const groups = groupByCategory(rows);
    expect(groups.map((g) => g.category)).toEqual(['runtime', 'server', 'ui', 'build']);
    expect(groups[1]?.rows.map((r) => r.name)).toEqual(['axios', 'Express']);
    const order = groups.map((g) => SOFTWARE_CATEGORIES.indexOf(g.category));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('draws no group for a category with no row', () => {
    expect(groupByCategory([])).toEqual([]);
  });
});

describe('a left-to-right value inside an Arabic sentence', () => {
  it('is isolated, so «عبر @babel/traverse» and «المطلوب ^7.8.5» keep their order', () => {
    expect(ltrIsolate('@babel/traverse')).toBe('\u2066@babel/traverse\u2069');
    expect(ltrIsolate('^7.8.5')).toBe('\u2066^7.8.5\u2069');
  });
});

describe('a check in flight', () => {
  // The live region follows the SERVER's word on a check. «فحص الآن» being on its way says nothing
  // about one: a 409 (a check already running elsewhere), a 429 or a network error ends it with no
  // check at all, and «اكتمل الفحص» then would be false.
  const DONE = 'اكتمل الفحص.';

  it('announces the end of a check the page followed, and nothing when none was in flight', () => {
    expect(announcementAfter(true, false, '', DONE)).toBe(DONE);
    // A refused «فحص الآن»: the server never said a check was in flight, so nothing is said.
    expect(announcementAfter(false, false, '', DONE)).toBe('');
    expect(announcementAfter(false, false, DONE, DONE)).toBe(DONE);
  });

  it('clears itself when the next check starts, so every completion is a change to announce', () => {
    let said = '';
    let was = false;
    const step = (inFlight: boolean): string => {
      said = announcementAfter(was, inFlight, said, DONE);
      was = inFlight;
      return said;
    };
    expect([step(true), step(false), step(true), step(true), step(false)]).toEqual([
      '',
      DONE,
      '',
      '',
      DONE,
    ]);
  });

  it('is a check asked for or running — the page polls until neither', () => {
    expect(checkInFlight(undefined)).toBe(false);
    expect(checkInFlight(dto())).toBe(false);
    expect(checkInFlight(dto({ requestedAt: '2026-12-14T10:00:00.000Z' }))).toBe(true);
    expect(checkInFlight(dto({ running: true }))).toBe(true);
  });

  it('names the sources that failed for anything in the last check, in the contract’s order', () => {
    expect(failedSources(dto())).toEqual([]);
    const tally = { asked: 3, answered: 3, failed: 0 };
    expect(
      failedSources(
        dto({
          sources: {
            npmRegistry: tally,
            npmAdvisories: tally,
            pypi: { asked: 10, answered: 0, failed: 10 },
            endoflife: { asked: 6, answered: 5, failed: 1 },
          },
        }),
      ),
    ).toEqual(['pypi', 'endoflife']);
  });
});

describe('the advisories dialog’s order', () => {
  it('puts the worst first, an unrated one above a moderate, and the waived ones last', () => {
    const sorted = sortAdvisories([
      advisory({ id: 'B', severity: 'low' }),
      advisory({ id: 'W', severity: 'critical', waivedUntil: '2027-01-01' }),
      advisory({ id: 'A', severity: 'moderate' }),
      advisory({ id: 'U', severity: 'unrated' }),
      advisory({ id: 'H', severity: 'high' }),
    ]);
    expect(sorted.map((a) => a.id)).toEqual(['H', 'U', 'A', 'B', 'W']);
  });
});
