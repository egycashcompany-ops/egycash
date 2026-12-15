// «بلوجو كل حاجة جنبها» — every logo key the contracts declare has its mark, and each mark is the
// one it claims to be. The only web spec that imports simple-icons: the page itself loads the
// marks lazily, in their own chunk.
import { describe, expect, it } from 'vitest';
import { SOFTWARE_COMPONENTS, SOFTWARE_LOGO_KEYS } from '@ecms/contracts';
import { LIGHT_MARK_LUMINANCE, STACK_LOGOS, luminanceOf, tileFor } from './stack-logos';

describe('the logo set', () => {
  it.each([...SOFTWARE_LOGO_KEYS])('%s has its own mark: a path and a colour', (key) => {
    const icon = STACK_LOGOS[key];
    expect(icon, `${key} has no mark`).toBeDefined();
    expect(icon.slug).toBe(key);
    expect(icon.path.length).toBeGreaterThan(0);
    expect(icon.hex).toMatch(/^[0-9A-F]{6}$/i);
  });

  it('holds exactly the keys the contracts declare — no dead import, no missing mark', () => {
    expect(Object.keys(STACK_LOGOS).sort()).toEqual([...SOFTWARE_LOGO_KEYS].sort());
  });

  it('draws a mark for every catalog row that names one', () => {
    const named = SOFTWARE_COMPONENTS.flatMap((c) => (c.logoKey === null ? [] : [c.logoKey]));
    expect(named.length).toBeGreaterThan(0);
    for (const key of named) expect(STACK_LOGOS[key]?.path, key).toBeTruthy();
  });
});

describe('the tile a mark sits on', () => {
  it('measures luminance on the WCAG scale', () => {
    expect(luminanceOf('000000')).toBe(0);
    expect(luminanceOf('FFFFFF')).toBeCloseTo(1, 5);
  });

  it('keeps the near-black marks on white, which is white in dark mode too', () => {
    for (const key of [
      'express',
      'socketdotio',
      'jsonwebtokens',
      'threedotjs',
      'railway',
    ] as const) {
      expect(tileFor(STACK_LOGOS[key].hex), key).toBe('light');
    }
  });

  it('puts the marks too light for white on a dark tile', () => {
    for (const key of ['vitest', 'react', 'prettier'] as const) {
      expect(luminanceOf(STACK_LOGOS[key].hex), key).toBeGreaterThan(LIGHT_MARK_LUMINANCE);
      expect(tileFor(STACK_LOGOS[key].hex), key).toBe('dark');
    }
  });
});
