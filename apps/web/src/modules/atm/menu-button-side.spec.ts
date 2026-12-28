// A settlement menu opens inside the page («قائمة طباعة النوتس», 2026-12-28): on the wider phones,
// in English, «Print Notes» starts a line of its own beside «Print the seals sheet», and its menu,
// held at the button's end, ran past the page's left edge.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { menuSide } from './components/settlements/MenuButton';

/** A 414 px phone: the screen, and the page's own scrolling frame inside its gutters. */
const PHONE = [
  { left: 0, right: 414 },
  { left: 16, right: 398 },
];
const MENU = 224;

describe('the side a settlement menu is held at', () => {
  it('is the button’s end when the menu fits there, in both directions', () => {
    expect(menuSide({ left: 214, right: 398 }, MENU, PHONE, false)).toBe('end');
    expect(menuSide({ left: 16, right: 200 }, MENU, PHONE, true)).toBe('end');
  });

  it('is the start when the end would take the menu past the page', () => {
    // The button as it stood on that phone; the menu's left edge would have been at -29.
    expect(menuSide({ left: 17, right: 195 }, MENU, PHONE, false)).toBe('start');
    // The same button in a page read from the right.
    expect(menuSide({ left: 219, right: 397 }, MENU, PHONE, true)).toBe('start');
  });

  it('goes by the frame that clips the menu, not by the screen alone', () => {
    const button = { left: 60, right: 232 };
    expect(menuSide(button, MENU, [{ left: 0, right: 414 }], false)).toBe('end');
    expect(menuSide(button, MENU, PHONE, false)).toBe('start');
  });

  it('is the side that hides less when the menu fits at neither', () => {
    const narrow = [{ left: 16, right: 304 }];
    expect(menuSide({ left: 100, right: 200 }, MENU, narrow, false)).toBe('start');
    expect(menuSide({ left: 130, right: 230 }, MENU, narrow, false)).toBe('end');
  });

  // At the source: the menu opens on a click, and `apps/web` has no layout engine in its tests.
  it('is what the menu is drawn at, measured inside the frames that clip its button', () => {
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'components/settlements/MenuButton.tsx'),
      'utf8',
    );
    expect(source).toContain("side === 'end' ? 'end-0' : 'start-0'");
    expect(source).toContain('[{ left: 0, right: window.innerWidth }, ...scrollBoxes(box)]');
    expect(source).toContain("window.addEventListener('resize', place)");
  });
});
