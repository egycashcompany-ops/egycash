// The chip of a list's filter bar (P4.W1; shared since P5.W1a), proven against what it renders: what it
// names, on its mark and in its words; a document's number after them, whole and left to right; and the
// button that takes it off, named for a reader who does not see its glyph.
import { type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { text } from '../screen-fixtures';
import { LinkChip } from './LinkChip';

const drawn = (number?: string): string =>
  renderToStaticMarkup(
    <LinkChip
      of="warehouse"
      label="المخزن الرئيسي"
      {...(number === undefined ? {} : { number })}
      clearLabel="إزالة المخزن المختار"
      onClear={vi.fn()}
    />,
  );

describe('the chip of what an address asks', () => {
  it('says what it names by its label alone, where it has no number', () => {
    const html = drawn();
    expect(html).toContain('data-link-chip="warehouse"');
    expect(text(html)).toBe('المخزن الرئيسي');
    expect(html).not.toContain('dir="ltr"');
  });

  it('keeps a number whole and left to right, after its label', () => {
    const html = drawn('ITM-00001');
    expect(html).toContain('<span dir="ltr" class="whitespace-nowrap">ITM-00001</span>');
    expect(text(html)).toBe('المخزن الرئيسي ITM-00001');
  });

  it('is taken off by a button that sends no form and says what it does', () => {
    expect(drawn()).toMatch(
      /<button type="button" aria-label="إزالة المخزن المختار" title="إزالة المخزن المختار"/u,
    );
  });

  it('is taken off when its button is pressed', () => {
    const onClear = vi.fn();
    // No hook in it, so it is called for what it draws, and its button for what a press does.
    const chip = LinkChip({ of: 'item', label: 'x', clearLabel: 'y', onClear }) as ReactElement<{
      children: ReactElement<{ onClick?: () => void }>[];
    }>;
    chip.props.children.find((part) => part.type === 'button')?.props.onClick?.();
    expect(onClear).toHaveBeenCalledOnce();
  });
});
