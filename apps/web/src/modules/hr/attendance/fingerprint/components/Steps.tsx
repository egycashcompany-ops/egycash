// The four steps, always in sight: where you are, what you chose, and the way back to change it.
import { type ReactNode } from 'react';
import { useAppSelector } from '../../../../../store';
import { formatNumber } from '../../../../../shared/lib/format';
import { useT } from '../../../../../platform/localization/useT';
import { CheckIcon } from '../../../../../shared/ui/icons';

export const STEPS = ['machine', 'person', 'finger', 'transfer'] as const;
export type Step = (typeof STEPS)[number];

export const STEPS_CSS = `
.fpr-steps{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));padding:16px 8px}
.fpr-step{position:relative;display:flex;flex-direction:column;align-items:center;gap:6px;padding:0 4px;border:0;background:none;color:var(--mute);text-align:center;font-size:14px;font-weight:700}
.fpr-step:not(:first-child)::before{content:"";position:absolute;top:20px;inset-inline-end:calc(50% + 30px);width:calc(100% - 60px);height:4px;border-radius:9px;background:var(--fp-track)}
.fpr-step[data-s=done]::before,.fpr-step[data-s=now]::before{background:var(--fp-br)!important}
.fpr-step .no{display:grid;place-items:center;width:44px;height:44px;border-radius:99px;border:2px solid var(--ln2);background:var(--p1);font-size:17px}
.fpr-step[data-s=now]{color:var(--ink)}
.fpr-step[data-s=now] .no{border-color:var(--fp-br-solid);background:var(--fp-br-solid);color:#fff;box-shadow:0 0 0 6px var(--fp-br-soft)}
.fpr-step[data-s=done] .no{border-color:var(--fp-ok-fill);background:var(--fp-ok-fill);color:#fff}
.fpr-step .got{max-width:100%;min-height:18px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;font-weight:600;color:var(--fp-br-ink)}
button.fpr-step{cursor:pointer}button.fpr-step:hover .no{filter:brightness(1.08)}
button.fpr-step:focus-visible{outline:2px solid var(--br);outline-offset:2px;border-radius:14px}
.fpr-ask{font-size:22px;font-weight:800;text-align:center}
.fpr-panel{padding:26px 22px 30px}
`;

export const Steps = ({
  now,
  got,
  onBack,
}: {
  now: Step;
  /** What was chosen at a step, shown under it. */
  got: Partial<Record<Step, string | null>>;
  /** Null while nothing may be changed: a finger is being read, or the person is registered. */
  onBack: ((s: Step) => void) | null;
}): JSX.Element => {
  const t = useT();
  const locale = useAppSelector((s) => s.locale.locale);
  const at = STEPS.indexOf(now);
  return (
    <ol className="fpo-panel fpr-steps">
      {STEPS.map((s, i) => {
        const state = i < at ? 'done' : i === at ? 'now' : 'next';
        const inner: ReactNode = (
          <>
            <span className="no fpo-num">
              {state === 'done' ? <CheckIcon className="h-5 w-5" /> : formatNumber(i + 1, locale)}
            </span>
            {t(`attendance.fpReg.step.${s}`)}
            <bdi className="got">{i <= at ? got[s] : null}</bdi>
          </>
        );
        return (
          <li key={s} className="contents">
            {state === 'done' && onBack !== null ? (
              <button type="button" className="fpr-step" data-s={state} onClick={() => onBack(s)}>
                {inner}
              </button>
            ) : (
              <div
                className="fpr-step"
                data-s={state}
                aria-current={state === 'now' ? 'step' : undefined}
              >
                {inner}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
};
