// The two things a multi-select filter has to get right, and one thing the bar around it must.
//
// A filter you have forgotten you set is worse than no filter, so the count in the trigger and the
// reset affordance are not decoration — they are how a filtered list admits that it is filtered.
// Both are invisible to typecheck and lint, and both fail silently, so they are asserted here.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { type Locale } from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import {
  MultiSelect,
  MultiSelectOptionText,
  clearEveryPick,
  emptyListText,
  floatingSpot,
  triggerInSight,
  withAllMatches,
  multiSelectKey,
  nextActiveOption,
  optionLabel,
  panelIsColumn,
  selectionSummary,
  triggerPress,
} from './MultiSelect';
import { FilterBar } from './FilterBar';

const render = (node: JSX.Element, locale: Locale = 'en'): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
    },
  });
  return renderToStaticMarkup(<Provider store={store}>{node}</Provider>);
};

const noop = (): void => undefined;
const OPTIONS = [
  { value: 'waiting', label: 'Waiting' },
  { value: 'accepted', label: 'Accepted' },
  { value: 'rejected', label: 'Rejected' },
];

const bar = (locale: Locale, active: boolean): string =>
  render(
    <FilterBar onClear={noop} hasActiveFilters={active}>
      <span />
    </FilterBar>,
    locale,
  );

/** The text of the trigger button, tags stripped — what a reader actually sees on it. */
const trigger = (markup: string): string =>
  markup
    .slice(markup.indexOf('>', markup.indexOf('<button')) + 1, markup.indexOf('<svg'))
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const CARS = [
  { value: 'ZZ0104', label: 'ZZ0104 — س ص 104', shortLabel: 'ZZ0104' },
  { value: 'ZZ0105', label: 'ZZ0105 — س ص 105', shortLabel: 'ZZ0105' },
  { value: 'ZZ0106', label: 'ZZ0106 — س ص 106', shortLabel: 'ZZ0106' },
  { value: 'ZZ0107', label: 'ZZ0107 — س ص 107', shortLabel: 'ZZ0107' },
];

/** People, where the VALUE is an opaque id rather than the thing the reader recognises. */
const DRIVERS = [
  {
    value: '6a9c87ff7ae99d20407ded49',
    label: 'محمد القليوبي البنداري — 9910022',
    shortLabel: 'محمد القليوبي البنداري',
  },
  {
    value: '6a9d579fe017f8c85ade413b',
    label: 'جمال أحمد محمد — 9910031',
    shortLabel: 'جمال أحمد محمد',
  },
];

// The IT registers' name filter: a list that could not be READ must not claim nothing matched.
describe('emptyListText — what an empty list says', () => {
  const t = (key: string): string => `«${key}»`;

  it('says it is loading while the answer is on its way', () => {
    expect(emptyListText(t, { searching: true, emptyText: 'failed' })).toBe('«common.loading»');
  });

  it('says the owner’s words when it has them, and «no results» when it does not', () => {
    expect(emptyListText(t, { searching: false, emptyText: 'Could not load' })).toBe(
      'Could not load',
    );
    expect(emptyListText(t, { searching: false })).toBe('«common.noResults»');
  });
});

describe('optionLabel — what one chosen value is CALLED', () => {
  it('names a car by its code, which is also its value', () => {
    expect(optionLabel(CARS, 'ZZ0104')).toBe('ZZ0104');
  });

  it('names a person by their NAME, never by the id that identifies them', () => {
    // The defect: chips printed the value, so a filter naming «محمد القليوبي البنداري» in its list
    // showed «6a9c87ff7ae99d20407ded49» on the chip that removes him.
    expect(optionLabel(DRIVERS, '6a9c87ff7ae99d20407ded49')).toBe('محمد القليوبي البنداري');
    expect(optionLabel(DRIVERS, '6a9c87ff7ae99d20407ded49')).not.toContain('6a9c87ff');
  });

  it('falls back to the value when the options no longer carry it', () => {
    // A server-backed list has moved on; the only honest name left is the value itself.
    expect(optionLabel(DRIVERS, 'gone')).toBe('gone');
  });

  it('is the SAME answer the trigger gives, so chip and trigger cannot disagree', () => {
    const ids = DRIVERS.map((d) => d.value);
    expect(selectionSummary(DRIVERS, ids, 3)).toBe(
      ids.map((id) => optionLabel(DRIVERS, id)).join(', '),
    );
  });
});

describe('selectionSummary', () => {
  it('names one choice by itself', () => {
    expect(selectionSummary(CARS, ['ZZ0104'], 3)).toBe('ZZ0104');
  });

  it('names every choice up to the limit', () => {
    expect(selectionSummary(CARS, ['ZZ0104', 'ZZ0105'], 3)).toBe('ZZ0104, ZZ0105');
    expect(selectionSummary(CARS, ['ZZ0104', 'ZZ0105', 'ZZ0106'], 3)).toBe(
      'ZZ0104, ZZ0105, ZZ0106',
    );
  });

  it('collapses the tail past the limit, still naming the first of them', () => {
    expect(selectionSummary(CARS, ['ZZ0104', 'ZZ0105', 'ZZ0106', 'ZZ0107'], 3)).toBe(
      'ZZ0104, ZZ0105 +2',
    );
  });

  it('prefers the SHORT form, because a trigger has one row', () => {
    // The list says "ZZ0104 — س ص 104"; the trigger has no space for the plate.
    expect(selectionSummary(CARS, ['ZZ0104'], 3)).not.toContain('س ص');
  });

  it('falls back to the list label when there is no short form', () => {
    // The alarm filter: the VALUE is 'red', which is not what a reader should be shown.
    const levels = [
      { value: 'yellow', label: 'أصفر' },
      { value: 'red', label: 'أحمر' },
    ];
    expect(selectionSummary(levels, ['yellow', 'red'], 3)).toBe('أصفر, أحمر');
  });

  it('still names a choice the options no longer carry', () => {
    // A server-backed list has moved on; the value is the only thing left to say.
    expect(selectionSummary(CARS, ['ZZ9999'], 3)).toBe('ZZ9999');
  });

  it('keeps the order they were CHOSEN in, not the order the options arrive in', () => {
    expect(selectionSummary(CARS, ['ZZ0106', 'ZZ0104'], 3)).toBe('ZZ0106, ZZ0104');
  });
});

describe('MultiSelect — naming the choices (opt-in)', () => {
  it('shows its label while nothing is chosen', () => {
    expect(
      trigger(
        render(
          <MultiSelect
            showSelectedValues
            label="كود السيارة"
            options={CARS}
            value={[]}
            onChange={noop}
          />,
        ),
      ),
    ).toBe('كود السيارة');
  });

  it('shows the VALUES once something is chosen, not a count', () => {
    const markup = render(
      <MultiSelect
        showSelectedValues
        label="كود السيارة"
        options={CARS}
        value={['ZZ0104', 'ZZ0105']}
        onChange={noop}
      />,
    );
    expect(trigger(markup)).toBe('ZZ0104, ZZ0105');
    // The count badge is redundant once the values are named, and must not sit beside them.
    expect(trigger(markup), 'no bare count').not.toMatch(/\b2\b/);
    expect(markup, 'the count badge is gone').not.toContain('rounded-full bg-brand-600');
  });

  it('collapses a long selection rather than stretching the row', () => {
    const markup = render(
      <MultiSelect
        showSelectedValues
        label="كود السيارة"
        options={CARS}
        value={CARS.map((c) => c.value)}
        onChange={noop}
      />,
    );
    expect(trigger(markup)).toBe('ZZ0104, ZZ0105 +2');
    // …and the full text stays reachable on hover, since the box itself is width-capped.
    expect(markup).toContain('truncate');
    expect(markup).toContain('title="ZZ0104, ZZ0105 +2"');
  });

  it('stays identifiable to a screen reader — the label does not leave with the text', () => {
    const markup = render(
      <MultiSelect
        showSelectedValues
        label="كود السيارة"
        options={CARS}
        value={['ZZ0104']}
        onChange={noop}
      />,
    );
    expect(markup).toContain('aria-label="كود السيارة"');
  });

  it('changes NOTHING for a bar that has not opted in', () => {
    // Every existing consumer omits the prop. Same label, same count, same markup as before.
    const before = render(
      <MultiSelect
        label="Status"
        options={OPTIONS}
        value={['waiting', 'accepted']}
        onChange={noop}
      />,
    );
    expect(trigger(before)).toBe('Status 2');
    expect(before).toContain('rounded-full bg-brand-600');
    expect(
      trigger(render(<MultiSelect label="Status" options={OPTIONS} value={[]} onChange={noop} />)),
    ).toBe('Status');
  });
});

describe('MultiSelect', () => {
  it('says how many are selected, so a filtered list never looks unfiltered', () => {
    const markup = render(
      <MultiSelect
        label="Status"
        options={OPTIONS}
        value={['waiting', 'accepted']}
        onChange={noop}
      />,
    );
    expect(markup).toContain('>2<');
  });

  it('shows no count when nothing is selected', () => {
    const markup = render(
      <MultiSelect label="Status" options={OPTIONS} value={[]} onChange={noop} />,
    );
    expect(markup).toContain('Status');
    expect(markup).not.toContain('>0<');
  });

  it('keeps its own label so the control is identifiable when collapsed', () => {
    const markup = render(
      <MultiSelect label="Education level" options={OPTIONS} value={[]} onChange={noop} />,
    );
    expect(markup).toContain('aria-label="Education level"');
    expect(markup).toContain('aria-expanded="false"');
  });

  it('announces itself as taking more than one answer', () => {
    // Collapsed, so only the trigger is in the markup — but the trigger must already say a popup
    // is coming, or a screen reader user meets a button that appears to do nothing.
    const markup = render(
      <MultiSelect label="Status" options={OPTIONS} value={[]} onChange={noop} />,
    );
    expect(markup).toContain('aria-haspopup="listbox"');
  });
});

describe('FilterBar reset', () => {
  it('appears only once filters are actually set', () => {
    expect(bar('en', false)).not.toContain('aria-label="Clear filters"');
    expect(bar('en', true)).toContain('aria-label="Clear filters"');
  });

  it('is an icon button that stays named for screen readers and on hover', () => {
    const markup = bar('en', true);
    expect(markup).toContain('title="Clear filters"');
    // Colour is the point of the change — it must not blend into the row of grey controls.
    expect(markup).toContain('amber');
  });

  it('is labelled in Arabic too', () => {
    expect(bar('ar', true)).toContain('aria-label="مسح عوامل التصفية"');
  });
});

describe('clearable — «امسح اللى اختارته كله» in one press', () => {
  const picked = (clearable: boolean, value: string[], locale: Locale = 'en'): string =>
    render(
      <MultiSelect
        label="Cars"
        options={CARS}
        value={value}
        onChange={noop}
        clearable={clearable}
        showSelectedValues
      />,
      locale,
    );

  it('puts a ✕ beside the closed trigger once something is picked', () => {
    const html = picked(true, ['ZZ0104', 'ZZ0105']);
    expect(html).toContain('data-multiselect-clear="true"');
    expect(html).toContain('aria-label="Clear all — Cars"');
  });

  it('labels it in Arabic too', () => {
    expect(picked(true, ['ZZ0104'], 'ar')).toContain('title="مسح الكل"');
  });

  it('shows no ✕ while nothing is picked', () => {
    expect(picked(true, [])).not.toContain('data-multiselect-clear');
  });

  it('leaves every screen that has not asked for it exactly as it was', () => {
    expect(picked(false, ['ZZ0104'])).not.toContain('data-multiselect-clear');
  });

  it('puts the ✕ AFTER the trigger, outside it — a button cannot hold another', () => {
    const html = picked(true, ['ZZ0104']);
    const triggerEnd = html.indexOf('</button>', html.indexOf('aria-haspopup="listbox"'));
    expect(html.indexOf('data-multiselect-clear')).toBeGreaterThan(triggerEnd);
    // …and the trigger still reads as before: the chosen value, not the ✕'s label.
    expect(trigger(html)).toBe('ZZ0104');
  });

  it('makes room at the trigger’s end so the chosen values never run under the ✕', () => {
    expect(picked(true, ['ZZ0104'])).toMatch(/aria-haspopup="listbox"[^>]*class="[^"]*\bpe-9\b/u);
  });
});

// «الموشر فى الفلاتر كلها لما اجى انزل بالسعم ل تحت مش بينول عشان اختار» and «فلتر قطع الغيار لما
// بختار حاجه وتتمسح بحتاج ارجع المؤشر تانى عشان اكتب لا انا عاوز المؤسر يفضل موجود».
//
// The list is behind a click and this suite has no DOM, so the keys are held through the two
// functions the component reads them with, and what only a browser can show — where the focus
// goes — through the source.
describe('the keyboard walks the list — «لما اجى انزل بالسعم ل تحت»', () => {
  const PARTS = [
    { value: 'p1', label: 'فلتر زيت' },
    { value: 'p2', label: 'فلتر هواء' },
    { value: 'p3', label: 'تيل فرامل' },
  ];

  it('Down starts at the first option and walks down one at a time', () => {
    expect(nextActiveOption(PARTS, null, 'ArrowDown')).toBe('p1');
    expect(nextActiveOption(PARTS, 'p1', 'ArrowDown')).toBe('p2');
    expect(nextActiveOption(PARTS, 'p2', 'ArrowDown')).toBe('p3');
  });

  it('Up walks back, and from nothing starts at the bottom', () => {
    expect(nextActiveOption(PARTS, 'p3', 'ArrowUp')).toBe('p2');
    expect(nextActiveOption(PARTS, null, 'ArrowUp')).toBe('p3');
  });

  it('wraps at both ends, as the single-pick Combobox does', () => {
    expect(nextActiveOption(PARTS, 'p3', 'ArrowDown')).toBe('p1');
    expect(nextActiveOption(PARTS, 'p1', 'ArrowUp')).toBe('p3');
  });

  it('Home and End jump to the ends', () => {
    expect(nextActiveOption(PARTS, 'p2', 'Home')).toBe('p1');
    expect(nextActiveOption(PARTS, 'p2', 'End')).toBe('p3');
  });

  it('follows the OPTION, not the row, when a pick reorders the list', () => {
    // The car and driver filters put what is picked first. On p2 when p3 is picked and jumps to
    // the top, the next Down still goes to the option after p2 — not to whatever is now second.
    const reordered = [PARTS[2]!, PARTS[0]!, PARTS[1]!];
    expect(nextActiveOption(reordered, 'p1', 'ArrowDown')).toBe('p2');
  });

  it('starts over when the highlighted option was typed out of the list', () => {
    expect(nextActiveOption([PARTS[2]!], 'p1', 'ArrowDown')).toBe('p3');
  });

  it('highlights nothing in an empty list', () => {
    expect(nextActiveOption([], null, 'ArrowDown')).toBeNull();
  });
});

describe('what each key does — from the search box and from the trigger alike', () => {
  const at = (
    key: string,
    from: 'search' | 'trigger' | 'other',
    open = true,
    highlighted = false,
  ): ReturnType<typeof multiSelectKey> => multiSelectKey(key, { open, highlighted, from });

  it('the arrows move the highlight from the search box, not the caret', () => {
    expect(at('ArrowDown', 'search')).toBe('move');
    expect(at('ArrowUp', 'search')).toBe('move');
  });

  it('the arrows move it from the trigger too — a short list has no search box', () => {
    expect(at('ArrowDown', 'trigger')).toBe('move');
  });

  it('an arrow on the CLOSED trigger opens the list', () => {
    expect(at('ArrowDown', 'trigger', false)).toBe('open');
    expect(at('ArrowUp', 'trigger', false)).toBe('open');
  });

  it('…and on the closed list’s ✕ it does not — Enter there would clear every pick', () => {
    expect(at('ArrowDown', 'other', false)).toBeNull();
    expect(at('ArrowUp', 'other', false)).toBeNull();
  });

  it('Enter picks the highlighted option', () => {
    expect(at('Enter', 'search', true, true)).toBe('pick');
    expect(at('Enter', 'trigger', true, true)).toBe('pick');
  });

  it('Enter with nothing highlighted keeps its old meaning — the typed codes, the trigger', () => {
    // The car filter's box takes `215 - 216` on Enter; that must survive the new key.
    expect(at('Enter', 'search', true, false)).toBeNull();
    expect(at('Enter', 'trigger', true, false)).toBeNull();
  });

  it('Enter on another button in the panel presses THAT button', () => {
    // A chip's × or «مسح الكل» with the keyboard's focus on it does what it says.
    expect(at('Enter', 'other', true, true)).toBeNull();
  });

  it('Home and End stay with the caret while the search box has focus', () => {
    expect(at('Home', 'search')).toBeNull();
    expect(at('End', 'search')).toBeNull();
    expect(at('Home', 'trigger')).toBe('move');
  });

  it('Escape closes an open list and leaves a closed one alone', () => {
    expect(at('Escape', 'search')).toBe('close');
    expect(at('Escape', 'trigger', false)).toBeNull();
  });

  it('typing is typing', () => {
    expect(at('a', 'search', true, true)).toBeNull();
    expect(at(' ', 'search', true, true)).toBeNull();
  });
});

describe('the trigger — opening asks afresh, closing only closes', () => {
  // «كولراى » with its trailing space waits in the car filter's box for a number, and the list
  // closing takes it. Closed by its own trigger, the box used to be emptied in the same batch as the
  // close, so `onClose` found nothing to take — while a click outside or Escape did take it.
  it('opens a closed list and asks its search afresh — the owner may still hold the last query', () => {
    expect(triggerPress(false)).toEqual({ open: true, searchAfresh: true });
  });

  it('closes an open list and leaves its search as typed, for `onClose` to read', () => {
    expect(triggerPress(true)).toEqual({ open: false, searchAfresh: false });
  });

  it('is what the trigger does — no second way of clearing the search on the way out', () => {
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'MultiSelect.tsx'),
      'utf8',
    )
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    const trigger = source.slice(
      source.indexOf('ref={triggerRef}'),
      source.indexOf('className=', source.indexOf('ref={triggerRef}')),
    );
    expect(trigger).toContain('const press = triggerPress(open);');
    expect(trigger).toContain("if (press.searchAfresh) searchFor('');");
    expect(trigger).not.toMatch(/^\s*searchFor\(''\);/mu);
  });
});

describe('the caret stays in the search box — «عاوز المؤسر يفضل موجود»', () => {
  /** Source with comments stripped: a call named only in prose must not keep a guard green. */
  const source = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), 'MultiSelect.tsx'),
    'utf8',
  )
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  const option = source.slice(
    source.indexOf('role="option"'),
    source.indexOf('</button>', source.indexOf('role="option"')),
  );
  const toggle = source.slice(source.indexOf('const toggle ='), source.indexOf('const clearAll ='));

  it('pressing an option does not take the focus from the search box', () => {
    expect(option).toContain('onMouseDown={(e) => e.preventDefault()}');
    // …and the click still picks, exactly as it did.
    expect(option).toContain('onClick={() => toggle(option.value)}');
  });

  it('every pick, by mouse, chip or Enter, hands the focus back to the search box', () => {
    expect(toggle).toContain('searchRef.current?.focus()');
    expect(source).toContain('ref={searchRef}');
  });

  it('the spare-parts filter still empties the box on a pick — only the caret stays', () => {
    expect(toggle).toMatch(/if \(clearSearchOnPick && query !== ''\) searchFor\(''\)/u);
  });

  it('the list does not close on a pick — the next one is one keystroke away', () => {
    expect(toggle).not.toContain('setOpen');
  });

  it('the keys are read on the whole control, so they work wherever its focus is', () => {
    expect(source).toMatch(/<div ref=\{boxRef\}[^>]*onKeyDown=\{onKeyDown\}/u);
  });

  it('names the highlighted option to a screen reader', () => {
    expect(source).toContain("'aria-activedescendant': optionId(activeIndex)");
    expect(option).toContain('id={optionId(index)}');
  });

  it('tints the highlighted row grey, never purple — purple is what is PICKED', () => {
    const tint = /highlighted &&\s*'([^']*)'/u.exec(option)?.[1] ?? '';
    expect(tint).toContain('bg-slate-100');
    expect(tint).not.toMatch(/brand|violet|purple/u);
    // …and outlined, so it is told from the hover's grey on the row the pointer rests on.
    expect(tint).toContain('ring-slate-300');
  });

  it('scrolls to the highlight on a KEY, not whenever its row moves', () => {
    // A pick by mouse in the car or driver filter moves the picked option to the top, and the
    // highlighted row with it; following that would scroll the list out from under the pointer.
    const scroll = source.slice(
      source.indexOf('useEffect(() => {'),
      source.indexOf('}, [steps]);'),
    );
    expect(scroll).toContain('scrollIntoView');
    expect(scroll).not.toContain('activeIndex');
  });

  it('opened from the keyboard, waits on the first row of the list as DRAWN', () => {
    // The car and driver filters search for themselves: when the key lands they still hold the
    // last search's list, so a value read from it would highlight a row in the middle of the
    // fresh one.
    const opening = source.slice(
      source.indexOf("action === 'open'"),
      source.indexOf("action === 'move'"),
    );
    expect(opening).toContain('setEdge(');
    expect(opening).not.toContain('setActive(');
  });
});

describe('a list that floats — a table’s column filter, «يكون Drop Down بـ Multi select»', () => {
  const viewport = { width: 1366, height: 768, rtl: true };
  const trigger = { top: 200, bottom: 232, left: 900, right: 1000 };

  it('opens under the trigger, along the text from its start edge — the right, in Arabic', () => {
    const spot = floatingSpot(trigger, 256, viewport);
    expect(spot.below).toBe(true);
    expect(spot.top).toBe(236);
    expect(spot.left).toBe(1000 - 256);
    expect(spot.maxHeight).toBe(288);
    expect(floatingSpot(trigger, 256, { ...viewport, rtl: false }).left).toBe(900);
  });

  it('never past either side of the screen', () => {
    expect(floatingSpot({ ...trigger, left: 0, right: 100 }, 256, viewport).left).toBe(8);
    expect(
      floatingSpot({ ...trigger, left: 1300, right: 1366 }, 256, { ...viewport, rtl: false }).left,
    ).toBe(1366 - 256 - 8);
  });

  it('opens above a trigger near the bottom, its bottom on the trigger — as tall as the room', () => {
    const low = { ...trigger, top: 700, bottom: 732 };
    const spot = floatingSpot(low, 256, viewport);
    expect(spot.below).toBe(false);
    expect(spot.bottom).toBe(768 - 700 + 4);
    expect(spot.maxHeight).toBe(288);
    // Little room either side: the larger side, as tall as it allows.
    const short = floatingSpot({ ...trigger, top: 150, bottom: 182 }, 256, {
      ...viewport,
      height: 300,
    });
    expect(short.below).toBe(false);
    expect(short.maxHeight).toBe(150 - 4 - 8);
  });

  it('the compact trigger is shorter and smaller, the filter bar’s is as it was', () => {
    const props = { label: 'L', options: [], value: [], onChange: () => {} };
    expect(render(<MultiSelect {...props} size="sm" />)).toMatch(
      /<button[^>]*class="[^"]*\bh-8 py-1 text-xs\b/,
    );
    const plain = render(<MultiSelect {...props} />);
    expect(plain).toMatch(/<button[^>]*class="[^"]*\bpy-2 text-sm\b/);
    expect(plain).not.toContain('h-8');
  });

  it('a closed list asks for no values (`loadOptions`) and names its picks from `options`', () => {
    const markup = render(
      <MultiSelect
        label="L"
        options={[{ value: 'a', label: 'SYN A' }]}
        loadOptions={() => {
          throw new Error('closed');
        }}
        value={['a']}
        onChange={() => {}}
        showSelectedValues
      />,
    );
    expect(markup).toContain('SYN A');
  });

  it('leads Tab through a floating panel’s own controls, closing at either end', () => {
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'MultiSelect.tsx'),
      'utf8',
    );
    const start = source.indexOf("if (floating && open && e.key === 'Tab')");
    expect(start).toBeGreaterThan(0);
    const tab = source.slice(start, source.indexOf('const from =', start));
    // From the trigger, into the panel's first stop.
    expect(tab).toContain('first.focus()');
    // Out at either end: the list closes, the focus goes on from the trigger.
    // The next stop by document order — the focus may sit on a scrolling list, not a stop.
    expect(tab).toContain('items.find((item) => followsInDocument(target, item))');
    expect(tab).toContain('next.focus()');
    expect(tab).toContain('setOpen(false)');
    expect(tab).toContain('triggerRef.current?.focus()');
    expect(tab).toContain('if (e.shiftKey) e.preventDefault()');
    // The options are the arrows', not Tab's — in a floating list only.
    // Neither the options nor their scrolling list.
    expect(source.split('{...(floating ? { tabIndex: -1 } : {})}')).toHaveLength(3);
  });

  it('brings a half-hidden trigger into sight when its floating list opens', () => {
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'MultiSelect.tsx'),
      'utf8',
    );
    const effect = source.slice(source.indexOf('if (!placedRef.current) {'));
    expect(
      effect.indexOf("scrollIntoView?.({ block: 'nearest', inline: 'nearest' })"),
    ).toBeLessThan(effect.indexOf('const place = (): void =>'));
  });

  it('Enter in the search ticks every match, and unticks them when all are ticked', () => {
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'MultiSelect.tsx'),
      'utf8',
    );
    expect(source).toContain('pickAllMatches(allMatchesPicked);');
    // The same words twice still change the live region.
    expect(source).toContain('(last === words ? `${words}\\u00A0` : words)');
  });

  it('offers «every match» only while the search looks for a letter or a digit', () => {
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'MultiSelect.tsx'),
      'utf8',
    );
    expect(source).toMatch(
      /const matchesRow =\s+pickMatches && !remote && \/\[\\p\{L\}\\p\{N\}\]\/u\.test\(query\)/,
    );
    // The owner's matcher, when given, replaces the app's own rule.
    // It reads the option's own search words when it has them, else its label.
    expect(source).toContain('(match ?? foldIncludes)(o.searchText ?? o.label, query)');
  });

  it('closes when its trigger scrolls out of sight — off the screen or out of a clipping box', () => {
    const trigger = { top: 200, bottom: 232, left: 900, right: 1000 };
    const table = { top: 150, bottom: 700, left: 300, right: 1200 };
    expect(triggerInSight(trigger, [table], 1366, 768)).toBe(true);
    // The table turned sideways: the trigger left the table's box.
    expect(triggerInSight({ ...trigger, left: 1250, right: 1350 }, [table], 1366, 768)).toBe(false);
    // The page scrolled the trigger up under the top bar, out of the page's scroll box.
    expect(
      triggerInSight({ ...trigger, top: 30, bottom: 62 }, [{ ...table, top: 56 }], 1366, 768),
    ).toBe(false);
    // Off the screen with no clipping box at all.
    expect(triggerInSight({ ...trigger, top: -40, bottom: -8 }, [], 1366, 768)).toBe(false);
  });

  it('names its picks to a screen reader — the question, then what is picked', () => {
    const props = {
      label: 'فلترة الكود',
      options: [
        { value: 'a', label: '70493' },
        { value: 'b', label: '70492' },
      ],
      onChange: () => {},
    };
    const named = render(<MultiSelect {...props} value={['a', 'b']} showSelectedValues />, 'ar');
    expect(named).toContain('aria-label="فلترة الكود"');
    const described = /aria-describedby="([^"]+)"/.exec(named)?.[1] ?? '';
    expect(described).not.toBe('');
    expect(named).toContain(`id="${described}" class="max-w-48 truncate" title="70493, 70492"`);
    // A count-only trigger, and nothing picked, describe nothing.
    expect(render(<MultiSelect {...props} value={['a']} />, 'ar')).not.toContain(
      'aria-describedby',
    );
    expect(render(<MultiSelect {...props} value={[]} showSelectedValues />, 'ar')).not.toContain(
      'aria-describedby',
    );
  });

  it('makes a lazy list once per opening and pick, and never sets an unchanged spot', () => {
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'MultiSelect.tsx'),
      'utf8',
    );
    expect(source).toContain('[open, pickedKey, loadOptions === undefined, loadKey]');
    expect(source).not.toMatch(/const listed = open && loadOptions/);
    expect(source).not.toContain('setSpot((current)');
    expect(source).toContain('if (sameSpot(spotRef.current, next)) return;');
  });

  it('a press on the floating panel is not a press outside it', () => {
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), 'MultiSelect.tsx'),
      'utf8',
    );
    expect(source).toContain('useOnClickOutside(insideRefs');
    expect(source).toContain('[boxRef, panelRef]');
    expect(source).toContain('createPortal(panel, document.body)');
  });
});

describe('«every match» — what it does to the picks', () => {
  it('adds the matches not yet picked after the picks, in the list’s order, once each', () => {
    expect(withAllMatches(['b', 'x'], ['a', 'b', 'c'], false)).toEqual(['b', 'x', 'a', 'c']);
    expect(withAllMatches([], ['a', 'b'], false)).toEqual(['a', 'b']);
  });

  it('drops exactly the matches, keeping every other pick in its order', () => {
    expect(withAllMatches(['x', 'a', 'y', 'b'], ['a', 'b', 'c'], true)).toEqual(['x', 'y']);
    expect(withAllMatches(['x'], [], true)).toEqual(['x']);
  });

  it('never changes what it was given', () => {
    const value = ['a'];
    withAllMatches(value, ['b'], false);
    expect(value).toEqual(['a']);
  });
});

describe('opening a list at the page’s edge moves nothing — «المنيو بيطلع شمال برا الشاشة وبيغير الـ UI»', () => {
  const source = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), 'MultiSelect.tsx'),
    'utf8',
  );

  it('focuses the search box after the list is placed, never by autoFocus, never scrolling', () => {
    // No autoFocus on the search box: it focused the box before the pin moved the list into the
    // screen, and the browser scrolled the board sideways to reach it.
    expect(source).not.toMatch(/\n\s*autoFocus\n/);
    expect(source).toContain('searchRef.current?.focus({ preventScroll: true })');
    // And after the pin's effect, which places the list.
    expect(source.indexOf('searchRef.current?.focus({ preventScroll: true })')).toBeGreaterThan(
      source.indexOf("const [pin, setPin] = useState<'left' | 'right' | null>(null);"),
    );
  });

  it('tells its owner as it opens — a click or an arrow key — before anything is picked', () => {
    // The trigger opens a closed list (`triggerPress`) — and tells its owner before it does.
    expect(source).toContain('if (press.open) onOpen?.();');
    const click = source.slice(source.indexOf('const press = triggerPress(open);'));
    expect(click.indexOf('onOpen?.();')).toBeLessThan(click.indexOf('setOpen(press.open);'));
    const keyOpen = source.slice(source.indexOf("if (action === 'open') {"));
    expect(keyOpen.indexOf('onOpen?.();')).toBeLessThan(keyOpen.indexOf('setOpen(true);'));
  });
});

// The accident form's car picker — «ممكن اختار فى الاول عربيتين وبعد كدا اكتب المبلغ … ويكتب جنب
// العربية انه هو الاختارها او الاختيار كان تلقائى» — asks three things of this control that no
// other screen does. Each is opt-in: every one of the other bars must read, and behave, as before.
describe('three opt-ins for the accident form — every other bar exactly as it was', () => {
  const source = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), 'MultiSelect.tsx'),
    'utf8',
  )
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  /** The opening tag of the trigger's summary — the span the button is described by. */
  const summarySpan = (html: string): string =>
    /<span id="[^"]*-summary"[^>]*>/u.exec(html)?.[0] ?? '';

  it('`summaryMax` names more picks before the tail collapses — in the order they were picked', () => {
    const html = render(
      <MultiSelect
        showSelectedValues
        label="Cars"
        options={CARS}
        value={['ZZ0107', 'ZZ0104', 'ZZ0106', 'ZZ0105']}
        onChange={noop}
        summaryMax={4}
      />,
    );
    expect(trigger(html)).toBe('ZZ0107, ZZ0104, ZZ0106, ZZ0105');
    // A trigger asked to name them all may use its width: the filter bar's cap is not on it.
    expect(summarySpan(html)).not.toContain('max-w-48');
    expect(summarySpan(html)).toContain('truncate');
    expect(selectionSummary(CARS, ['ZZ0104', 'ZZ0105', 'ZZ0106'], 2)).toBe('ZZ0104 +2');
  });

  it('without it, three names and the filter bar’s cap, as before', () => {
    const html = render(
      <MultiSelect
        showSelectedValues
        label="Cars"
        options={CARS}
        value={CARS.map((c) => c.value)}
        onChange={noop}
      />,
    );
    expect(trigger(html)).toBe('ZZ0104, ZZ0105 +2');
    expect(summarySpan(html)).toContain('max-w-48 truncate');
  });

  it('an option’s `tag` is drawn after its label in the open list', () => {
    const html = renderToStaticMarkup(
      <MultiSelectOptionText
        option={{
          value: 'ZZ0104',
          label: 'ZZ0104 — 1,250.00',
          tag: <span data-transfer-tag="auto">اختيار تلقائي</span>,
        }}
      />,
    );
    expect(html.indexOf('ZZ0104 — 1,250.00')).toBeLessThan(html.indexOf('اختيار تلقائي'));
    expect(html).toContain('data-multiselect-tag="true"');
    // Without one, the row's words are exactly what they were.
    expect(renderToStaticMarkup(<MultiSelectOptionText option={CARS[0]!} />)).toBe(
      '<span class="truncate">ZZ0104 — س ص 104</span>',
    );
    // The list's rows draw it — and only the list's rows.
    expect(source).toContain('<MultiSelectOptionText option={option} />');
    expect(source.match(/<MultiSelectOptionText /g)).toHaveLength(1);
  });

  it('…and never in the trigger', () => {
    const tagged = CARS.map((car) => ({ ...car, tag: <span>اختيار يدوي</span> }));
    const html = render(
      <MultiSelect
        showSelectedValues
        label="Cars"
        options={tagged}
        value={['ZZ0104']}
        onChange={noop}
      />,
      'ar',
    );
    expect(trigger(html)).toBe('ZZ0104');
    expect(html).not.toContain('اختيار يدوي');
  });

  it('`onClear` stands in for `onChange([])` when every pick is cleared at once', () => {
    const calls: string[] = [];
    clearEveryPick(
      (next) => calls.push(`change:${next.join(',')}`),
      () => calls.push('clear'),
    );
    expect(calls).toEqual(['clear']);
    calls.length = 0;
    clearEveryPick((next) => calls.push(`change:${next.join(',')}`), undefined);
    expect(calls, 'without it, as always').toEqual(['change:']);
  });

  it('on all three ways of clearing everything — and unticking one pick still says `onChange`', () => {
    const clearAll = source.slice(
      source.indexOf('const clearAll ='),
      source.indexOf('const onKeyDown ='),
    );
    expect(clearAll).toContain('clearEveryPick(onChange, onClear);');
    expect(clearAll).not.toContain('onChange([])');
    // The ✕ beside the trigger and the clearable list's «مسح الكل» are `clearAll`; the other
    // list's «مسح التحديد» clears every pick too.
    expect(source).toContain(
      'onClick={clearable ? clearAll : () => clearEveryPick(onChange, onClear)}',
    );
    const toggle = source.slice(
      source.indexOf('const toggle ='),
      source.indexOf('const clearAll ='),
    );
    expect(toggle).toContain('onChange(value.includes(option)');
    expect(toggle).not.toContain('onClear');
  });

  it('keeps the «+n» tail as every RTL bar reads it today', () => {
    // The sample's proposal also held the tail left-to-right; it is NOT shipped — it would change
    // every Arabic filter bar's trigger, which none of them asked for.
    expect(
      selectionSummary(
        CARS,
        CARS.map((c) => c.value),
        3,
      ),
    ).toBe('ZZ0104, ZZ0105 +2');
    expect(source).not.toMatch(/\\u2066/u);
  });
});

// «طاقم الصراف الآلي — الوظائف» (2026-12-14): «ازاى اضيف تانى الحاجات اللى انا علمت عليها مش مخليانى اعرف
// احدد حاج تانى». Its picks are chips; with eight of them the capped panel held the search and the
// chips and no list, so nothing more could be picked. A list that opts in (`chipsScroll`) is a column
// whose list shrinks, and its chips scroll in a height of their own. Opt-in: the single-driver
// pickers show chips without `clearable` and keep the panel they have.
describe('MultiSelect — chips never leave the list no room (opt-in)', () => {
  const panelSource = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), 'MultiSelect.tsx'),
    'utf8',
  );

  it('lays a list that opts in out as a column, as a clearable or floating one', () => {
    expect(panelIsColumn({ chipsScroll: true, clearable: false, floating: false })).toBe(true);
    expect(panelIsColumn({ chipsScroll: false, clearable: true, floating: false })).toBe(true);
    expect(panelIsColumn({ chipsScroll: false, clearable: false, floating: true })).toBe(true);
  });

  it('leaves every other list as it was: its list keeps its own height', () => {
    // A plain list, and one with chips that is neither clearable nor floating (a single-driver picker).
    expect(panelIsColumn({ chipsScroll: false, clearable: false, floating: false })).toBe(false);
    expect(panelSource).toContain('panelIsColumn({ chipsScroll, clearable, floating })');
    expect(panelSource).toContain("column ? 'min-h-0 flex-1' : 'max-h-52'");
  });

  it('gives the chips a height of their own only for a clearable list or one that opts in', () => {
    const chipsBox = panelSource.slice(
      panelSource.indexOf('{chips && selected > 0 && ('),
      panelSource.indexOf('{value.map((selectedValue) =>'),
    );
    expect(chipsBox).toContain("(clearable || chipsScroll) && 'max-h-24 shrink-0 overflow-y-auto'");
  });

  it('is turned on by «طاقم الصراف الآلي — الوظائف»', () => {
    const card = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        '../../modules/atm/components/settings/CrewJobTitlesCard.tsx',
      ),
      'utf8',
    );
    expect(card).toMatch(/\n\s*chips\n[\s\S]*?\n\s*chipsScroll\n/);
    expect(card).toContain('panelWidth="w-full"');
  });
});
