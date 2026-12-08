// The neutral palette moved into CSS variables — and nothing anyone can see moved with it.
//
// `slate` now reads `rgb(var(--slate-N) / <alpha-value>)` so that a module (the gold vault) can
// re-dress the neutrals under its own scope. The price of that is one promise, and this file holds
// it: at `:root`, every `--slate-*` triplet is Tailwind's own slate, channel for channel. If it is,
// every `slate-*` utility in ECMS outside the gold scope renders exactly as it did before — the same
// promise P12-A made for `brand`. If one digit drifts, a hairline border across the whole app turns
// a shade warmer and nobody notices for a month; this notices now.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import colors from 'tailwindcss/colors';

const STYLES = resolve(dirname(fileURLToPath(import.meta.url)), '../../styles.css');

const channels = (hex: string): string => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(' ');
};

/** The `:root { … }` block of styles.css, where the app-wide defaults live. */
const rootBlock = (): string => {
  const css = readFileSync(STYLES, 'utf8');
  const start = css.indexOf(':root {');
  if (start === -1) throw new Error('styles.css has no :root block');
  return css.slice(start, css.indexOf('}', start));
};

describe('slate at :root is Tailwind’s slate, exactly', () => {
  const block = rootBlock();
  const shades = Object.entries(colors.slate as Record<string, string>);

  it('covers every shade Tailwind defines', () => {
    expect(shades.length).toBe(11);
  });

  it.each(shades)('--slate-%s', (shade, hex) => {
    const match = new RegExp(`--slate-${shade}:\\s*([0-9 ]+);`).exec(block);
    expect(match, `--slate-${shade} is declared at :root`).not.toBeNull();
    expect(match?.[1]?.trim()).toBe(channels(hex));
  });
});
