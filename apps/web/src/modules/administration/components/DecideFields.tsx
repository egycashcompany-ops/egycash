// What a decision's dialog asks, whichever document it is on (P4 plan §9.4, §13.2; P4.W3): approve or
// reject, and the words that go with it, a comment when approving and the reason a rejection must give.
// A purchase request's, an order's and a stock adjustment's decide with it; what one of them asks between
// the two, as a request's cut quantities, is its child. The reason alone is the box of their acts that ask
// why: a return's and a cancel's.
//
// It holds nothing: the dialog owns the choice, the words and what it still lacks.
import { type ReactNode } from 'react';
import { type ApprovalDecision } from '@ecms/contracts';
import { useT } from '../../../platform/localization/useT';
import { Field, Textarea } from '../../../shared/ui/form';
import { type RequiredFields } from '../../../shared/ui/required-fields';
import { REASON_MAX } from '../lib/purchase-request-form';

const P = 'administration.purchaseRequests';

/** Why an act is done, in the reader's own words. */
export const ReasonField = ({
  label,
  value,
  onChange,
  required,
  missing,
}: {
  label: string;
  value: string;
  onChange: (words: string) => void;
  required: boolean;
  /** Save was pressed while it is required and empty. */
  missing: boolean;
}): JSX.Element => (
  <Field label={label} required={required} missing={missing}>
    <Textarea
      dir="auto"
      rows={3}
      maxLength={REASON_MAX}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  </Field>
);

export const DecideFields = ({
  decision,
  onDecision,
  comment,
  onComment,
  required,
  children,
}: {
  /** Null until one of the two is chosen. */
  decision: ApprovalDecision | null;
  onDecision: (choice: ApprovalDecision) => void;
  comment: string;
  onComment: (words: string) => void;
  /** The dialog's required values, whose keys here are `decision` and `comment`. */
  required: RequiredFields;
  children?: ReactNode;
}): JSX.Element => {
  const t = useT();
  const rejecting = decision === 'rejected';
  return (
    <>
      <Field
        label={t(`${P}.dialogs.decide.decision`)}
        required
        missing={required.isMissing('decision')}
      >
        {/* A choice of one of two, as IT's segmented choice writes it. */}
        <div
          role="radiogroup"
          aria-label={t(`${P}.dialogs.decide.decision`)}
          className="inline-flex overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700"
        >
          {(['approved', 'rejected'] as const).map((choice) => (
            <button
              key={choice}
              type="button"
              role="radio"
              aria-checked={decision === choice}
              data-decision={choice}
              onClick={() => onDecision(choice)}
              // The ring is drawn inside, since the group clips what is outside it.
              className={`px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500/40 ${
                decision === choice
                  ? 'bg-brand-600 text-white dark:bg-brand-500'
                  : 'bg-white text-slate-700 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              {t(choice === 'approved' ? 'common.approve' : 'common.reject')}
            </button>
          ))}
        </div>
      </Field>

      {children}

      <ReasonField
        label={t(rejecting ? `${P}.fields.rejectionReason` : `${P}.dialogs.decide.comment`)}
        value={comment}
        onChange={onComment}
        required={rejecting}
        missing={required.isMissing('comment')}
      />
    </>
  );
};
