// A count on a gold page's title line — «١٢٤ سبيكة» — drawn as a gold chip by `gold-paper-theme.css`.
// Figures, never a sentence: the page header still has no subtitle.
import { fmtCount } from '../lib/gold-format';

export const GoldFigure = ({ value, label }: { value: number; label: string }): JSX.Element => (
  <span data-gold-figure>
    <span className="tabular-nums">{fmtCount(value)}</span>
    <span className="font-medium opacity-80">{label}</span>
  </span>
);
