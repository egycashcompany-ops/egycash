// A face with their journey drawn round it: one arc per phase, filled as far as they went and red
// where they were refused. The words beside it always say the same thing.
import { Portrait } from '../../../../shared/ui/Portrait';
import { type Journey } from './journey';

const R = 46;
const point = (turn: number): string => {
  const angle = turn * 2 * Math.PI - Math.PI / 2;
  return `${(50 + R * Math.cos(angle)).toFixed(2)} ${(50 + R * Math.sin(angle)).toFixed(2)}`;
};

export const JourneyRing = ({
  journey: { of, at, tone },
  name,
  url = null,
  large = false,
}: {
  journey: Journey;
  name: string;
  url?: string | null;
  large?: boolean;
}): JSX.Element => {
  const gap = of === 1 ? 0.0005 : 0.022;
  const side = large ? 124 : 66;
  return (
    <span className="iq-ring" style={{ width: side, height: side }}>
      <svg viewBox="0 0 100 100" aria-hidden>
        {Array.from({ length: of }, (_, i) => (
          <path
            key={i}
            strokeWidth={large ? 6 : 7}
            d={`M${point(i / of + gap)} A${String(R)} ${String(R)} 0 ${of === 1 ? '1' : '0'} 1 ${point((i + 1) / of - gap)}`}
            {...(i === at || (tone === 'ok' && i < at) ? { 'data-tone': tone } : {})}
            data-on={i < at}
          />
        ))}
      </svg>
      <Portrait url={url} name={name} size={large ? 'xl' : 'md'} decorative />
    </span>
  );
};
