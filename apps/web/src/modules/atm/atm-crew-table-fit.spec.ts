// Revision 6 of docs/12-planning/atm-crew-board.md (2026-12-14) — the owner, on «الطاقم الثابت للصراف
// الآلي»: «مش عاوز الاسكرول اللى تحت دا». The ATM crew table (the board's and the standing page's: one
// body, `AtmCrewPlanBody`) fits beside the narrow menu at every width from 1280 to 1920 with 15px
// scrollbars — the table's own and, on a laptop's height, the page frame's (`BOARD_FRAME`) — measured
// in Chromium over the real stack. Each box takes its larger width only where the table still fits.
// Pinned here as source, as the module's other specs are (no DOM).
//
// The governing rule of the ATM design: a shared piece the ATM pages change keeps its default. The
// slot box (`CrewPlanSlot`) is the CIT boards' too («لوحة التشغيلة», «الطاقم الثابت»): its width is
// set for this table through `PLAN_TABLE`, never in its own file.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (rel: string): string =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const BODY = read('./components/crew/AtmCrewPlanBody.tsx');
const SLOT = read('../operations/components/CrewPlanSlot.tsx');
const CIT_BOARD = read('../operations/pages/CrewBoardPage.tsx');
const CIT_STANDING = read('../operations/pages/StandingCrewPage.tsx');
const SIDEBAR = read('../../platform/layout/Sidebar.tsx');

/** `PLAN_TABLE`'s text: from its name to the end of its `cn(…)`. */
const planTable = (): string => {
  const at = BODY.indexOf('const PLAN_TABLE = cn(');
  expect(at).toBeGreaterThan(-1);
  return BODY.slice(at, BODY.indexOf('\n);', at));
};

describe('the ATM crew table’s widths (revision 6)', () => {
  it('the slot box keeps each smaller width until the table fits the larger one — on this table only', () => {
    const table = planTable();
    for (const rule of [
      // 1360–1399: 8.25rem (CrewPlanSlot's 8.75rem); 1440–1459: 8.75rem (its 9.75rem from 1440).
      "'min-[1360px]:max-[1399px]:[&_td_[data-slot-zone]]:!w-[8.25rem]'",
      "'min-[1440px]:max-[1459px]:[&_td_[data-slot-zone]]:!w-[8.75rem]'",
      // 1750–1829: 9.75rem (its 10.5rem from 1750); 1900–1909: 10.5rem (its 12.25rem from 1900).
      "'min-[1750px]:max-[1829px]:[&_td_[data-slot-zone]]:!w-[9.75rem]'",
      "'min-[1900px]:max-[1909px]:[&_td_[data-slot-zone]]:!w-[10.5rem]'",
    ]) {
      expect(table).toContain(rule);
    }
    expect(table.match(/data-slot-zone\]\]:!w-/gu)).toHaveLength(4);
  });

  it('«القطاع», «الاتجاه» and «النوع» step up where the table fits, no longer at 1750', () => {
    expect(BODY).toContain('<div className="w-[7rem] min-[1830px]:w-[8.5rem]">');
    expect(BODY).toContain(
      '<div className="w-[7rem] min-[1460px]:w-[8rem] min-[1830px]:w-[10rem]">',
    );
    expect(BODY).toContain(
      '<div className="w-[7.75rem] min-[1360px]:max-[1399px]:w-[7rem] min-[1830px]:w-[8.5rem]">',
    );
    expect(BODY).not.toMatch(/<div className="w-\[[\d.]+rem\][^"]*min-\[1750px\]:w-/u);
  });

  // Revision 6's review (2026-12-14): with 15px scrollbars the menu strip's icon column (56px, its
  // icons 36px between 8px sides) takes a vertical scrollbar wherever its icons outgrow the screen
  // (the ATM module's do at 900px), and its icons then ran 6px past it: a sideways bar at the strip's
  // foot, at the page's bottom edge — the last thing on these pages that scrolled sideways. A page that asks (`data-nav-strip-fit`) gets sides of 0:
  // the icons stand where they stood, beside the scrollbar or without one. The strip is every
  // page's, so it keeps its 8px sides elsewhere — the CIT pages' among them.
  it('the menu strip fits its icons beside its scrollbar on the two ATM pages only (opt-in)', () => {
    const strip = /<div className="([^"]*)">\s*<ModuleSwitcher/u.exec(SIDEBAR)?.[1] ?? '';
    expect(strip).toBe(
      'flex flex-1 flex-col items-center gap-1 overflow-y-auto px-2 py-3 [body:has([data-nav-strip-fit])_&]:px-0',
    );
    // The body's frame asks — the board's and the standing page's (one body).
    expect(BODY).toContain(
      '<div\n        className={BOARD_FRAME}\n        data-crew-plan="true"\n        data-atm-crew-board="true"\n        data-nav-strip-fit="true"',
    );
    expect(BODY.split('data-nav-strip-fit="true"')).toHaveLength(2);
    for (const page of [CIT_BOARD, CIT_STANDING]) expect(page).not.toContain('data-nav-strip-fit');
  });

  it('the CIT pages are untouched: the slot box’s own steps, the CIT boxes’ widths, no override', () => {
    expect(SLOT).toContain(
      "'relative flex min-h-[2.25rem] w-[8.75rem] min-w-full flex-col gap-1 rounded-lg p-0.5 transition-colors min-[1440px]:w-[9.75rem] min-[1750px]:w-[10.5rem] min-[1900px]:w-[12.25rem]',",
    );
    expect(CIT_BOARD).toContain('<div className="w-[7.75rem] min-[1750px]:w-[8.5rem]">');
    for (const page of [CIT_BOARD, CIT_STANDING]) {
      expect(page).not.toContain('[data-slot-zone]]:!w-');
    }
  });
});
