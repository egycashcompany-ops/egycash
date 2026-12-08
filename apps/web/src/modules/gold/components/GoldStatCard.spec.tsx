// The gold dashboard's counter card, as the old `StatCard` in `pages/Dashboard.jsx` drew it: an icon
// tile, the label, the figure, and — on the weight cards — a small second line under the figure.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { GemGlyph, GoldStatCard, VaultGlyph } from './GoldStatCard';

const text = (html: string): string => html.replace(/<[^>]*>/gu, '');

describe('GoldStatCard', () => {
  it('draws the icon, the label, the figure and the hint line under it', () => {
    const html = renderToStaticMarkup(
      <GoldStatCard
        icon={GemGlyph}
        label="وزن الذهب"
        value="1,234,567.89 جم"
        hint="1,234.57 كجم"
      />,
    );
    expect(html).toContain('<svg');
    expect(text(html)).toBe('وزن الذهب1,234,567.89 جم1,234.57 كجم');
    // The old card's sizes: the full card is p-5 with a 12-unit icon tile and a 2xl figure.
    expect(html).toContain('p-5');
    expect(html).toContain('h-12 w-12');
    expect(html).toContain('text-2xl');
    expect(html).toContain('text-[11px]');
  });

  it('omits the hint line when there is none, and draws the compact card for a plain count', () => {
    const html = renderToStaticMarkup(
      <GoldStatCard compact icon={VaultGlyph} label="الخزائن" value="12" />,
    );
    expect(text(html)).toBe('الخزائن12');
    expect(html).not.toContain('text-[11px]');
    expect(html).toContain('p-3');
    expect(html).toContain('h-10 w-10');
    expect(html).toContain('text-lg');
  });

  it('sits on the shared card, which the gold theme turns into the old glass', () => {
    const html = renderToStaticMarkup(
      <GoldStatCard
        compact
        className="min-w-[120px] flex-1"
        icon={VaultGlyph}
        label="x"
        value="1"
      />,
    );
    expect(html).toContain('shadow-card');
    expect(html).toContain('min-w-[120px] flex-1');
  });
});
