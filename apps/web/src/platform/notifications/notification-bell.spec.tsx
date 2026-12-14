// The bell has to render what the server says, not a constant.
//
// WHY A TEST. What shipped was `const unread = 0` with a comment calling the inbox "a later
// feature". It rendered a bell, a popover and an empty state, and asked the server nothing —
// so notifications arrived on people's phones while the one place inside ECMS anybody would look
// for them was hard-coded to say there were none. Nothing threw. Nothing logged. The only report
// it could ever produce is somebody saying "the notification doesn't show in the bell".
//
// This suite has no DOM and cannot click (see `vitest.config.ts`), so it does not pretend to test
// the popover. What it pins is the one thing that made the bug possible and that static markup can
// still answer: the badge is READ FROM THE QUERY, so a count the server reports reaches the screen.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { localeSlice } from '../../store/localeSlice';
import { uiSlice } from '../../store/uiSlice';
import { authSlice } from '../../store/authSlice';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Locale } from '@ecms/contracts';
import { withReaderDigits } from '../../shared/lib/reader-digits-fixture';
import { NotificationBell } from './NotificationBell';

const SOURCE = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), 'NotificationBell.tsx'),
  'utf8',
);

/**
 * Render the bell with the unread count already in the cache.
 *
 * Seeding the cache rather than mocking `fetch` is what makes this a test of the COMPONENT: it
 * asserts that a count which reached the query reaches the badge, which is precisely the wiring
 * that was missing.
 */
const render = (count: number | undefined, signedIn = true, locale: Locale = 'ar'): string => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (count !== undefined) client.setQueryData(['notifications', 'unread-count'], { count });

  const store = configureStore({
    reducer: { locale: localeSlice.reducer, ui: uiSlice.reducer, auth: authSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      ui: { theme: 'dark' as const, sidebarOpen: false },
      auth: { me: null, status: signedIn ? ('signedIn' as const) : ('signedOut' as const) },
    },
  });

  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <NotificationBell />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

/** The badge is the only element carrying the unread pill's background. */
const badgeText = (markup: string): string | null =>
  /<span class="[^"]*bg-red-500[^"]*">([^<]*)<\/span>/.exec(markup)?.[1] ?? null;

describe('the unread badge', () => {
  it('shows the count the server reported', () => {
    // The assertion the old component could never pass: 3 in, 3 on screen.
    expect(badgeText(render(3))).toBe('3');
  });

  it('is not a constant — a different count renders differently', () => {
    // Guards the specific shape of the bug. A component that hard-coded `1` would pass the case
    // above; nothing that ignores the query passes this one.
    expect(badgeText(render(1))).toBe('1');
    expect(badgeText(render(7))).toBe('7');
  });

  it('caps at 9+ rather than widening the bell', () => {
    expect(badgeText(render(10))).toBe('9+');
    expect(badgeText(render(240))).toBe('9+');
  });

  it('shows nothing at all when there is nothing waiting', () => {
    // A zero badge is worse than none: it draws the eye to say there is nothing to see.
    expect(badgeText(render(0))).toBeNull();
  });

  it('shows nothing before the count has arrived', () => {
    // First paint, cache cold. A badge invented while the answer is still in flight would flicker
    // a wrong number at every page load.
    expect(badgeText(render(undefined))).toBeNull();
  });
});

// «الأرقام» — the badge is a count, so it is in the reader's digits (the owner's answer B of
// 8 December 2026): Latin by default and in English, Arabic-Indic for a reader who chose them.
describe('the badge in the reader’s digits', () => {
  it('is Latin for the default reader — «5», «9+»', () => {
    expect(badgeText(render(5))).toBe('5');
    expect(badgeText(render(12))).toBe('9+');
  });

  it('is Arabic-Indic for a reader who chose them — «٥», «٩+»', () => {
    withReaderDigits('arab', () => {
      expect(badgeText(render(5))).toBe('٥');
      expect(badgeText(render(12))).toBe('٩+');
      expect(badgeText(render(0))).toBeNull();
    });
  });

  it('is Latin in English under both choices', () => {
    withReaderDigits('arab', () => {
      expect(badgeText(render(5, true, 'en'))).toBe('5');
      expect(badgeText(render(12, true, 'en'))).toBe('9+');
    });
  });
});

describe('the bell itself', () => {
  it('still renders for a signed-out shell without asking for a count', () => {
    // The topbar mounts before the session resolves. Asking then would 401 on every poll.
    const markup = render(undefined, false);
    expect(markup).toContain('<button');
    expect(badgeText(markup)).toBeNull();
  });

  it('labels itself for screen readers in the active language', () => {
    // `.spec.tsx` exists in this repo chiefly to catch a component asking for a translation key
    // that does not exist — a raw dotted key reaching a user.
    expect(render(0)).toContain('aria-label="الإشعارات"');
  });
});

describe('the popover on a phone', () => {
  // The panel is anchored to the bell, and the bell sits in the MIDDLE of the topbar's icon row,
  // so a 24rem panel runs off whichever edge it opens toward — it appeared cut in half. There is
  // no anchor side that fits it; flipping only moves the overflow. Asserted against the source
  // because this harness has no DOM and cannot open the panel to look at it.

  it('never opens the anchored panel below the sm breakpoint', () => {
    expect(SOURCE).toContain('hidden');
    expect(SOURCE).toContain('sm:block');
  });

  it('sends a narrow viewport to the inbox instead', () => {
    expect(SOURCE).toContain('(min-width: 640px)');
    expect(SOURCE).toContain('NOTIFICATIONS_INBOX_PATH');
  });

  it('stacks above the topbar like the other popovers', () => {
    // The account menu and branch switcher both carry `z-30`; without it this one renders under
    // them, which looks like the panel is broken rather than layered.
    expect(SOURCE).toContain('z-30');
  });

  it('does not clamp with a viewport width, which was the fix that did not work', () => {
    // `max-w-[92vw]` still overflows from a mid-row anchor: 92vw measured from a button a third of
    // the way across the screen ends well past the far edge.
    expect(SOURCE).not.toContain('92vw');
  });
});
