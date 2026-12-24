// What a decision's dialog asks, whichever document it is on (P4.W3): the words under the choice are a
// comment while it approves, or while nothing is chosen, and the reason once it rejects, which alone is
// marked required. The API refuses a rejection without one.
import { describe, expect, it } from 'vitest';
import type { ApprovalDecision } from '@ecms/contracts';
import { type RequiredFields } from '../../../shared/ui/required-fields';
import { ar, renderScreen } from '../screen-fixtures';
import { DecideFields } from './DecideFields';

const P = 'administration.purchaseRequests';
const NOTHING_MISSING: RequiredFields = {
  missing: [],
  isMissing: () => false,
  attempt: 0,
  guard: (save) => () => void save(),
};

/** The labels as drawn, each with what marks it required. */
const labels = (decision: ApprovalDecision | null): string[] =>
  [
    ...renderScreen({
      element: (
        <DecideFields
          decision={decision}
          onDecision={() => undefined}
          comment=""
          onComment={() => undefined}
          required={NOTHING_MISSING}
        />
      ),
      route: '/',
      path: '/',
      keys: [],
    }).matchAll(/<label[^>]*>(.*?)<\/label>/gu),
  ].map(([, inside = '']) => inside.replace(/<[^>]+>/gu, '').trim());

describe('what a decision asks', () => {
  it('asks for the reason of a rejection, and marks it required then alone', () => {
    const choice = expect.stringMatching(
      new RegExp(`^${ar(`${P}.dialogs.decide.decision`)}.*\\*`, 'u'),
    );
    const comment = ar(`${P}.dialogs.decide.comment`);
    for (const decision of [null, 'approved'] as const) {
      expect(labels(decision), String(decision)).toEqual([choice, comment]);
    }
    expect(labels('rejected')).toEqual([
      choice,
      expect.stringMatching(new RegExp(`^${ar(`${P}.fields.rejectionReason`)}.*\\*`, 'u')),
    ]);
  });
});
