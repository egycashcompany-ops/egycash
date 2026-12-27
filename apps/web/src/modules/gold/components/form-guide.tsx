// The pieces every gold data-entry window is built from, so each reads the same way and walks its
// user through it:
//
//   · `GuideSteps` — the form's steps across the top, each ticked as it is filled in, the next one
//     to do lit in gold. The user always knows where they are and what is left.
//   · `FormSection` — one step's card: its number (a tick once done), a plain title, one line on
//     what goes here, then the fields.
//   · `MissingList` — beside the footer's buttons: exactly what still stops the form being saved
//     or approved, or a green "ready" when nothing does.
import { type ReactNode } from 'react';
import { useT } from '../../../platform/localization/useT';
import { CheckIcon } from '../../../shared/ui/icons';

export interface GuideStep {
  label: string;
  done: boolean;
}

/**
 * The form's steps, in order. In a wizard `current` is the step on screen and each step is a button
 * that goes to it; otherwise the first unfinished step is marked as the current one.
 */
export const GuideSteps = ({
  steps,
  current: shown,
  onSelect,
}: {
  steps: GuideStep[];
  current?: number;
  onSelect?: (index: number) => void;
}): JSX.Element => {
  const current = shown ?? steps.findIndex((step) => !step.done);
  return (
    <ol className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-2" aria-label="steps">
      {steps.map((step, index) => {
        const active = index === current;
        return (
          <li key={step.label} className="flex items-center gap-2">
            {index > 0 && (
              <span
                aria-hidden="true"
                className={`h-px w-6 sm:w-10 ${
                  steps[index - 1]?.done === true
                    ? 'bg-brand-500'
                    : 'bg-slate-300 dark:bg-slate-700'
                }`}
              />
            )}
            <button
              type="button"
              disabled={onSelect === undefined}
              onClick={() => onSelect?.(index)}
              aria-current={active ? 'step' : undefined}
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-bold transition enabled:hover:border-brand-400 disabled:cursor-default ${
                active
                  ? 'border-brand-500 bg-white text-slate-900 shadow-sm ring-2 ring-brand-400/30 dark:bg-slate-900 dark:text-slate-50'
                  : step.done
                    ? 'border-brand-400/60 bg-brand-50 text-brand-800 dark:border-brand-400/40 dark:bg-brand-500/15 dark:text-brand-100'
                    : active
                      ? 'border-brand-500 bg-white text-slate-900 shadow-sm ring-2 ring-brand-400/30 dark:bg-slate-900 dark:text-slate-50'
                      : 'border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400'
              }`}
            >
              <StepBadge n={index + 1} done={step.done && !active} active={active} />
              {step.label}
            </button>
          </li>
        );
      })}
    </ol>
  );
};

const StepBadge = ({
  n,
  done,
  active = false,
}: {
  n: number;
  done: boolean;
  active?: boolean;
}): JSX.Element => (
  <span
    aria-hidden="true"
    className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-extrabold ${
      done
        ? 'bg-brand-600 text-white'
        : active
          ? 'bg-brand-500 text-white'
          : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-200'
    }`}
  >
    {done ? <CheckIcon className="h-3 w-3" /> : n}
  </span>
);

/** One step of a form: its number, a title, one line of guidance, then its fields. */
export const FormSection = ({
  step,
  title,
  hint,
  done = false,
  actions,
  className = '',
  children,
}: {
  step: number;
  title: string;
  /** One line saying what goes here, in the user's words. */
  hint?: string;
  done?: boolean;
  /** Buttons that belong to this step (add a row, import), at the header's far end. */
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}): JSX.Element => (
  <section
    className={`rounded-2xl border bg-white/70 p-4 shadow-sm dark:bg-slate-900/60 ${
      done
        ? 'border-brand-400/40 dark:border-brand-400/25'
        : 'border-slate-200 dark:border-slate-700'
    } ${className}`}
  >
    <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
      <div className="flex min-w-0 items-start gap-2.5">
        <span
          className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full text-sm font-extrabold ${
            done
              ? 'bg-brand-600 text-white'
              : 'bg-brand-100 text-brand-800 dark:bg-brand-500/20 dark:text-brand-100'
          }`}
          aria-hidden="true"
        >
          {done ? <CheckIcon className="h-4 w-4" /> : step}
        </span>
        <div className="min-w-0">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-50">{title}</h3>
          {hint !== undefined && (
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {hint}
            </p>
          )}
        </div>
      </div>
      {actions !== undefined && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
    {children}
  </section>
);

/** What still stands between the user and saving: listed plainly, or "ready" in green. */
export const MissingList = ({
  items,
  readyLabel,
}: {
  items: string[];
  /** Overrides the default "ready" wording (e.g. a read-only document says it is locked). */
  readyLabel?: string;
}): JSX.Element => {
  const t = useT();
  if (items.length === 0) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
        <CheckIcon className="h-3.5 w-3.5" />
        {readyLabel ?? t('gold.form.ready')}
      </span>
    );
  }
  return (
    <span
      role="status"
      className="inline-flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-1 rounded-xl bg-amber-50 px-3 py-1.5 text-xs text-amber-800 dark:bg-amber-500/15 dark:text-amber-200"
    >
      <span className="font-bold">{t('gold.form.missing')}</span>
      {items.join('، ')}
    </span>
  );
};

/** A two-column grid for a section's fields that folds to one column on a narrow screen. */
export const FieldGrid = ({
  children,
  cols = 2,
}: {
  children: ReactNode;
  cols?: 1 | 2 | 3;
}): JSX.Element => (
  <div
    className={`grid gap-3 ${cols === 1 ? '' : cols === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'}`}
  >
    {children}
  </div>
);
