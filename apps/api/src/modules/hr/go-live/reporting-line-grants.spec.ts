// «تحديد تبعية المسميات الوظيفية» reaches whoever names the status officers by DEPLOYING (design
// E-9). Guarded here: the api starts it and the worker does not, and the mapping is the one decided,
// on keys that exist. The copy itself is proved against a real mongo in
// `tests/integration/hr-reporting-lines.spec.ts`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { platformPermissions } from '@ecms/contracts';
import { hrPermissions } from '../hr.module';
import {
  HR_REPORTING_LINE_GRANTS_MARK,
  HR_REPORTING_LINE_GRANT_PAIRS,
} from './reporting-line-grants';

/** Source with comments removed: a call commented out must not keep the guard green. */
const code = (path: string): string =>
  readFileSync(join(fileURLToPath(new URL('../../../../', import.meta.url)), path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

describe('the reporting-lines grant is copied by the deploy', () => {
  it('is started by the api, and not by the worker', () => {
    expect(code('src/server.ts')).toContain('startHrReportingLineGrantsGoLive();');
    expect(code('src/worker.ts')).not.toContain('startHrReportingLineGrantsGoLive');
  });

  it('runs once per version of the mapping', () => {
    expect(HR_REPORTING_LINE_GRANTS_MARK).toBe('go-live:hr-reporting-line-grants:v1');
  });

  it('gives the key to whoever names the status officers, and to nobody for arranging the chart', () => {
    expect(HR_REPORTING_LINE_GRANT_PAIRS).toEqual([
      { from: 'attendance.manageStatusOfficers', add: ['jobTitle.manageReporting'] },
    ]);
  });

  it('names only keys that exist', () => {
    const registered = new Set([...platformPermissions, ...hrPermissions].map(({ key }) => key));
    for (const pair of HR_REPORTING_LINE_GRANT_PAIRS) {
      for (const key of [pair.from, ...pair.add]) expect(registered.has(key), key).toBe(true);
    }
  });
});
