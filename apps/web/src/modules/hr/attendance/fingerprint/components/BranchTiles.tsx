// Which branch: one building each. Dark windows mean no machine there answers.
import { useT } from '../../../../../platform/localization/useT';
import { CheckIcon } from '../../../../../shared/ui/icons';
import { PropImg, usePropArt } from '../../../../it/components/fp-props';

export const TILES_CSS = `
.fpr-tiles{display:flex;flex-wrap:wrap;justify-content:center;gap:14px}
.fpr-tile{position:relative;display:flex;flex-direction:column;align-items:center;gap:8px;width:184px;padding:16px 12px 14px;border-radius:20px;border:2px solid var(--ln);background:var(--p2);color:var(--ink);
  font-size:15px;font-weight:700;line-height:1.35;text-align:center;cursor:pointer;transition:transform .2s cubic-bezier(.2,.7,.3,1),border-color .2s,box-shadow .2s}
.fpr-tile:hover:not(:disabled){transform:translateY(-3px);border-color:var(--fp-br-line);box-shadow:var(--lift)}
.fpr-tile:focus-visible{outline:2px solid var(--br);outline-offset:3px}
.fpr-tile[aria-checked=true]{border-color:var(--br);background:var(--fp-br-soft)}
.fpr-tile:disabled{cursor:not-allowed}.fpr-tile[data-dim=true]>img{opacity:.45}
.fpr-tile .tick{position:absolute;top:10px;inset-inline-end:10px;display:grid;place-items:center;width:26px;height:26px;border-radius:99px;border:2px solid var(--fp-line2);background:var(--p1);color:#fff}
.fpr-tile[aria-checked=true] .tick,.fpr-tile[data-has=true] .tick{border-color:var(--fp-br-solid);background:var(--fp-br-solid)}
.fpr-tile[data-done=true] .tick{border-color:var(--fp-ok-fill);background:var(--fp-ok-fill)}
@media (max-width:480px){.fpr-tiles{gap:10px}.fpr-tile{width:calc(50% - 5px)}}
`;

export const BranchTiles = ({
  branches,
  selected,
  label,
  onSelect,
}: {
  branches: { key: string; label: string; up: boolean; chosen?: boolean }[];
  selected: string | null;
  label: string;
  onSelect: (key: string) => void;
}): JSX.Element => {
  const t = useT();
  const { art } = usePropArt();
  return (
    <div role="radiogroup" aria-label={label} className="fpr-tiles">
      {branches.map((b) => (
        <button
          key={b.key}
          type="button"
          role="radio"
          aria-checked={b.key === selected}
          className="fpr-tile"
          data-has={b.chosen === true}
          onClick={() => onSelect(b.key)}
        >
          <PropImg art={art} name={b.up ? 'building' : 'buildingDark'} size={84} />
          {b.label}
          {!b.up && (
            <span className="fpo-pill" data-s="bad">
              {t('it.fp.state.offline')}
            </span>
          )}
          {(b.key === selected || b.chosen === true) && (
            <span className="tick" aria-hidden>
              <CheckIcon className="h-4 w-4" />
            </span>
          )}
        </button>
      ))}
    </div>
  );
};
