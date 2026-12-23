// The wiring, and the first step at once: ECMS → the branch → its machines, where a machine is picked.
// Drawn like IT's network page — the same objects, lit lines and moving dots — but on the panel's plain
// surface, with no coloured sky behind it (owner, 2026-12-22). A lit line answers, a red dashed one does
// not; the picked machine's line carries the dots.
import { type HrFpMachineDto } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { CheckIcon } from '../../../../../shared/ui/icons';
import { usePrefersReducedMotion } from '../../../../it/components/fp-board';
import { Packet, curve } from '../../../../it/components/fp-flow';
import { PropImg, usePropArt } from '../../../../it/components/fp-props';
import { artOf, pillOf } from '../lib/registration';

const ROW = 112;
const GAP = 12;
const TRUNK = 96;
const FAN = 136;
const DOTS = [0, 1 / 3, 2 / 3];

export const WIRES_CSS = `
.fpr{display:flex;align-items:stretch}
.fpr-side{display:none;flex:none;align-items:center}
@media (min-width:860px){.fpr-side{display:flex}}
.fpr-node{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;width:128px;padding-top:28px;line-height:20px;text-align:center;font-size:14px;font-weight:700}
.fpr-hub{display:grid;place-items:center;width:112px;height:112px;border-radius:99px;background:var(--fp-hub);border:3px solid var(--fp-br);box-shadow:0 14px 26px -8px color-mix(in srgb,var(--fp-br-solid) 45%,transparent)}
.fpr-hub[data-live=false]{border-color:var(--fp-line2);box-shadow:none}
.fpr-plane{position:relative;flex:none;direction:ltr}
[dir=rtl] .fpr-plane{transform:scaleX(-1)}
.fpr-plane svg{display:block;overflow:visible}
.fpr-line{fill:none;stroke-linecap:round;stroke:var(--fp-line2);stroke-width:3}
.fpr-line[data-on=true]{stroke:var(--fp-br);stroke-width:4}
.fpr-line[data-down=true]{stroke:var(--fp-bad-fill);stroke-width:2.5;stroke-dasharray:6 7;opacity:.75}
.fpr-glow{fill:none;stroke:var(--fp-br);stroke-width:15;opacity:.16}
.fpr-plane .fpf-dot{position:absolute;left:-6.5px;top:-6.5px;width:13px;height:13px;border-radius:99px;background:var(--fp-packet);border:2.5px solid var(--fp-br-solid);opacity:0;will-change:transform,opacity}
.fpr-list{display:flex;min-width:0;flex:1;flex-direction:column}
.fpr-m{display:flex;width:100%;align-items:stretch;overflow:hidden;border-radius:20px;border:1px solid var(--ln);background:var(--p2);color:var(--ink);text-align:start;cursor:pointer;
  transition:transform .2s cubic-bezier(.2,.7,.3,1),border-color .2s,box-shadow .2s}
.fpr-m:disabled{cursor:not-allowed}.fpr-m:disabled .stage img{opacity:.45}
.fpr-m:hover:not(:disabled){transform:translateY(-2px);border-color:var(--fp-br-line);box-shadow:var(--lift)}
.fpr-m[aria-checked=true]{border-color:var(--br);box-shadow:0 0 0 1px var(--br)}
.fpr-m:focus-visible{outline:2px solid var(--br);outline-offset:3px}
.fpr-m .stage{position:relative;display:grid;flex:none;place-items:center;width:124px;background:var(--fp-stage-s)}
.fpr-m .stage img{height:98px;width:auto;transition:transform .3s cubic-bezier(.2,.7,.3,1)}
.fpr-m:hover:not(:disabled) .stage img{transform:translateY(-3px) rotate(-1deg)}
.fpr-m .txt{display:flex;min-width:0;flex:1;flex-direction:column;align-items:flex-start;justify-content:center;gap:8px;padding:0 18px}
.fpr-m .pick[hidden]{display:none}.fpr-m .pick:not([hidden]){display:grid}.fpr-m .pick{flex:none;place-items:center;align-self:center;width:26px;height:26px;margin-inline-end:20px;border-radius:99px;border:2px solid var(--fp-line2);color:#fff}
.fpr-m[aria-checked=true] .pick{border-color:var(--fp-br-solid);background:var(--fp-br-solid)}
@media (max-width:520px){.fpr-m .stage{width:92px}.fpr-m .stage img{height:78px}.fpr-m .txt{padding:0 12px}.fpr-m .pick{margin-inline-end:12px}}
`;

export const RegistrationWires = ({
  branch,
  machines,
  selected,
  onSelect,
}: {
  branch: string;
  machines: HrFpMachineDto[];
  selected: string | null;
  onSelect: (key: string) => void;
}): JSX.Element => {
  const t = useT();
  const { art } = usePropArt();
  const still = usePrefersReducedMotion();
  const height = Math.max(machines.length * (ROW + GAP) - GAP, 190);
  const middle = height / 2;
  const top = (height - (machines.length * (ROW + GAP) - GAP)) / 2;
  const up = machines.some((m) => m.state !== 'serverOffline');
  const lines = machines.map((m, i) => ({ m, y: top + i * (ROW + GAP) + ROW / 2 }));
  const lit = lines.find(({ m }) => m.key === selected && m.state === 'ready') ?? null;
  const trunk = `M0,${String(middle)} H${String(TRUNK)}`;

  return (
    <div className="fpr">
      <div className="fpr-side" aria-hidden>
        <div className="fpr-node">
          <span className="fpr-hub" data-live={up}>
            <PropImg art={art} name={up ? 'hub' : 'hubDim'} size={92} />
          </span>
          ECMS
        </div>
        <div className="fpr-plane" style={{ width: TRUNK, height }}>
          <svg width={TRUNK} height={height}>
            {up && <path d={trunk} className="fpr-glow" />}
            <path d={trunk} className="fpr-line" data-on={up} data-down={!up} />
          </svg>
          {up &&
            !still &&
            DOTS.map((s) => (
              <Packet key={s} from={[0, middle]} to={[TRUNK, middle]} start={s} seconds={1.8} />
            ))}
        </div>
        <div className="fpr-node">
          <PropImg art={art} name={up ? 'building' : 'buildingDark'} size={116} />
          {branch}
        </div>
        <div className="fpr-plane" style={{ width: FAN, height }}>
          <svg width={FAN} height={height}>
            {/* The picked machine's line last, so it lies over the others where they leave the branch. */}
            {[...lines]
              .sort((a, b) => Number(a.m.key === selected) - Number(b.m.key === selected))
              .map(({ m, y }) => (
                <g key={m.key}>
                  {m === lit?.m && <path d={curve(0, middle, FAN, y)} className="fpr-glow" />}
                  <path
                    d={curve(0, middle, FAN, y)}
                    className="fpr-line"
                    data-on={m === lit?.m}
                    data-down={m.state !== 'ready'}
                  />
                </g>
              ))}
          </svg>
          {lit !== null &&
            !still &&
            DOTS.map((s) => (
              <Packet
                key={`${lit.m.key}-${String(s)}`}
                from={[0, middle]}
                to={[FAN, lit.y]}
                start={s}
                seconds={2.2}
              />
            ))}
        </div>
      </div>

      <div
        role="radiogroup"
        aria-label={t('attendance.fpReg.ask.machine')}
        className="fpr-list justify-center"
        style={{ gap: GAP }}
      >
        {machines.map((m) => (
          <button
            key={m.key}
            type="button"
            role="radio"
            aria-checked={m.key === selected}
            disabled={m.state !== 'ready'}
            onClick={() => onSelect(m.key)}
            className="fpr-m"
            style={{ height: ROW }}
          >
            <span className="stage">
              <img src={artOf(m)} alt="" draggable={false} />
            </span>
            <span className="txt">
              <span className="fpo-name max-w-full truncate">{m.name}</span>
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="fpo-pill" data-s={pillOf(m.state)}>
                  {t(`attendance.fpReg.state.${m.state}`)}
                </span>
              </span>
            </span>
            <span className="pick" aria-hidden hidden={m.state !== 'ready'}>
              {m.key === selected && <CheckIcon className="h-4 w-4" />}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
};
