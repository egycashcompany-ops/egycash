// The road somebody walked: one stop per phase, the line behind them green as far as they passed.
// Read down as lines or along as a path; the floor says which.
import { type ReactNode } from 'react';
import { type InquiryGroup } from '@ecms/contracts';
import { useT } from '../../../../platform/localization/useT';
import { CheckIcon, CloseIcon, MinusIcon } from '../../../../shared/ui/icons';
import { Dotted } from './Dotted';
import { GroupTag } from './GroupTag';
import { type Standing } from './journey';

export interface Stop {
  id: string;
  title: string;
  tone: Standing;
  /** What happened there, in a word. */
  result?: string | undefined;
  by?: string | null;
  at?: string | null;
  reason?: string | null | undefined;
}

const MARK: Record<Standing, ReactNode> = {
  ok: <CheckIcon />,
  bad: <CloseIcon />,
  warn: <MinusIcon />,
  off: <MinusIcon />,
  go: <span className="h-2.5 w-2.5 rounded-full bg-current" />,
};

export const Road = ({ stops }: { stops: readonly Stop[] }): JSX.Element => {
  const t = useT();
  /** Only somebody refused has one: without it, its column would be an empty third of the panel. */
  const why = stops.some((stop) => stop.reason != null);
  const said = (one: (stop: Stop) => unknown, key: string): string =>
    stops.some((stop) => one(stop) != null) ? t(`inquiry.col.${key}`) : '';
  return (
    <div className="iq-way" data-why={why}>
      <div className="iq-cols iq-stops" aria-hidden>
        <span className="iq-first">{t('inquiry.col.phase')}</span>
        <span>{said((s) => s.result, 'result')}</span>
        <span>{said((s) => s.by, 'by')}</span>
        <span>{said((s) => s.at, 'at')}</span>
        {why && <span className="iq-why-col">{t('inquiry.col.reason')}</span>}
      </div>
      <ol className="iq-road">
        {stops.map(({ id, title, tone, result, by, at, reason }) => (
          <li key={id} className="iq-stop" data-tone={tone} data-walked={tone === 'ok'}>
            <span className="iq-dot" data-now={tone === 'go'} aria-hidden>
              {MARK[tone]}
            </span>
            <h3>{title}</h3>
            <p className="is">{result}</p>
            <p className="by">{by}</p>
            <p className="at">{at}</p>
            {reason != null && (
              <p className="why" dir="auto">
                {reason}
              </p>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
};

/** One chapter of their life with the company: what they were, how it stands, and its road. */
export const Chapter = ({
  of,
  where = [],
  actions,
  stops,
  children,
}: {
  of: InquiryGroup;
  where?: readonly (string | null)[];
  actions?: ReactNode;
  stops: readonly Stop[];
  children?: ReactNode;
}): JSX.Element => (
  <section className="iq-panel">
    <header className="iq-head">
      <h2>
        <GroupTag of={of} />
      </h2>
      <span className="iq-where">
        <Dotted parts={where} />
      </span>
      <span className="ms-auto">{actions}</span>
    </header>
    <Road stops={stops} />
    {children}
  </section>
);
