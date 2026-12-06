// WHO may show a row filed in no unit — the whole list, pinned.
//
// `includeUnplaced` widens a hierarchical scope: a caller placed in branch A sees branch A's rows
// AND the rows filed nowhere. That is right for recruitment, where «not placed yet» is a real state
// a candidate arrives in from the public Apply page. It is WRONG almost everywhere else, where a
// null unit means a data fault and widening would quietly show one branch another branch's work.
//
// The owner's condition for the fix was "nothing outside recruitment changes behaviour". A reviewer
// cannot see that from a diff once the seam exists — the next repository to add one line is invisible
// — so the list lives here as a test. Adding a ninth opt-in fails this spec, and the failure asks
// whoever added it to say why their collection is like recruitment.
//
// This reads the source rather than the running repositories on purpose: the question is which
// collections DECLARE the widening, and a declaration is a fact about the code, not about a query.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..', '..');

/** Every `.ts` file under `apps/api/src`, excluding the specs themselves. */
const sourceFiles = (dir: string, found: string[] = []): string[] => {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      sourceFiles(path, found);
      continue;
    }
    if (!entry.endsWith('.ts') || entry.endsWith('.spec.ts')) continue;
    found.push(path);
  }
  return found;
};

/**
 * `base.repository.ts` is the SEAM, not a user of it: it carries the one line that forwards the
 * option on to `orgScopeMatch`. Counting the mechanism among the collections that ask for it would
 * make this spec fail for the one file that must contain the string.
 */
const SEAM = 'shared/base/base.repository.ts';

/** The repositories that ask for the widening, as repo-relative paths, sorted. */
const optedIn = (): string[] =>
  sourceFiles(SRC)
    .filter((path) => /includeUnplaced:\s*true/.test(readFileSync(path, 'utf8')))
    .map((path) => relative(SRC, path).split('\\').join('/'))
    .filter((path) => path !== SEAM)
    .sort();

const RECRUITMENT = [
  'modules/hr/recruitment/applicants/applicant.repository.ts',
  'modules/hr/recruitment/evaluation-batches/evaluation-batch.repository.ts',
  'modules/hr/recruitment/evaluations/evaluation.repository.ts',
  'modules/hr/recruitment/interviews/interview.repository.ts',
  'modules/hr/recruitment/job-offers/job-offer.repository.ts',
  'modules/hr/recruitment/screening/screening.repository.ts',
  'modules/hr/recruitment/timeline/recruitment-timeline.repository.ts',
  'modules/hr/recruitment/workflow/workflow-event.repository.ts',
];

describe('who may show a row filed in no unit', () => {
  it('is exactly the eight recruitment collections a candidate moves through', () => {
    expect(optedIn()).toEqual(RECRUITMENT);
  });

  it('is nothing outside recruitment — the owner’s condition for the fix', () => {
    const outside = optedIn().filter((path) => !path.startsWith('modules/hr/recruitment/'));
    expect(
      outside,
      `these collections would show every caller the rows filed nowhere: ${outside.join(', ')}`,
    ).toEqual([]);
  });

  it('covers every stage of the candidate’s journey, so no stage screen contradicts the list', () => {
    // The list above is not an arbitrary eight: it is the applicant, the four stage records, the
    // batch that packages an evaluation, and the two histories the screens read. A stage left out
    // would show the candidate in the list and then deny the stage screen that opens from the row.
    for (const stage of ['screening', 'interviews', 'evaluations', 'job-offers']) {
      expect(
        optedIn().some((path) => path.includes(`/recruitment/${stage}/`)),
        stage,
      ).toBe(true);
    }
  });
});
