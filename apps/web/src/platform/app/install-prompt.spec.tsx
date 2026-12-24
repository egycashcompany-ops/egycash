// «ثبّت تطبيق ECMS» — the popup, drawn from what it is given (`InstallAppPrompt.tsx`), in
// both languages; and its two hooks into the app, read from the source, which cannot be rendered
// whole in node: the event is listened for from `main.tsx`, and the popup is drawn in AppShell.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { localeSlice } from '../../store/localeSlice';
import { toReaderNumeral } from '../../shared/lib/format';
import { translate } from '../localization/i18n';
import { InstallAppDialogView } from './InstallAppPrompt';

// The Dialog portals into the page's body: node has none, so it is drawn in place.
(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const render = (node: JSX.Element, locale: 'ar' | 'en' = 'ar'): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
    },
  });
  return renderToStaticMarkup(<Provider store={store}>{node}</Provider>);
};

const noop = (): void => undefined;
const view = (offer: 'prompt' | 'iosSteps', locale: 'ar' | 'en', busy = false): string =>
  render(
    <InstallAppDialogView
      offer={offer}
      busy={busy}
      onInstall={noop}
      onNotNow={noop}
      onClose={noop}
    />,
    locale,
  );

const KEYS = [
  'platform.install.title',
  'platform.install.body',
  'platform.install.install',
  'platform.install.notNow',
  'platform.install.ios.share',
  'platform.install.ios.addToHome',
  'platform.install.ios.add',
  'platform.install.ios.safariOnly',
];

/** What the markup prints for a string: React escapes its quotes and ampersands. */
const printed = (key: string, locale: 'ar' | 'en'): string =>
  translate(locale, key).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');

describe('the install popup', () => {
  it('has every string it asks for, in both languages', () => {
    for (const locale of ['ar', 'en'] as const) {
      for (const key of KEYS) expect(translate(locale, key)).not.toBe(key);
    }
  });

  it.each(['ar', 'en'] as const)(
    'on Android, offers the browser’s install beside «ليس الآن» (%s)',
    (locale) => {
      const html = view('prompt', locale);
      expect(html).toContain('data-install-offer="prompt"');
      expect(html).toContain(printed('platform.install.title', locale));
      expect(html).toContain(printed('platform.install.install', locale));
      expect(html).toContain('data-variant="primary"');
      expect(html).toContain(printed('platform.install.notNow', locale));
      expect(html).not.toContain(printed('platform.install.ios.share', locale));
    },
  );

  it.each(['ar', 'en'] as const)(
    'on an iPhone, gives the three Home Screen steps and no install button (%s)',
    (locale) => {
      const html = view('iosSteps', locale);
      expect(html).toContain('data-install-offer="iosSteps"');
      expect(html.match(/<li /g)).toHaveLength(3);
      for (const key of [
        'platform.install.ios.share',
        'platform.install.ios.addToHome',
        'platform.install.ios.add',
        'platform.install.ios.safariOnly',
      ]) {
        expect(html).toContain(printed(key, locale));
      }
      // No install button: iOS has none to open (the English title says «Install» too).
      expect(html).not.toContain('data-variant="primary"');
    },
  );

  it('numbers the steps in the reader’s digits', () => {
    for (const locale of ['ar', 'en'] as const) {
      const [one, two, three] = [1, 2, 3].map((n) => toReaderNumeral(n, locale));
      expect(view('iosSteps', locale)).toMatch(new RegExp(`>${one}<.*>${two}<.*>${three}<`, 's'));
    }
  });

  it('holds «ليس الآن» while the browser’s dialog is open', () => {
    const html = view('prompt', 'ar', true);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>[^<]*ليس الآن/);
  });
});

const source = (relative: string): string =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8').replace(
    /^\s*\/\/.*$/gm,
    '',
  );

describe('where the popup lives', () => {
  it('listens for the browser’s event from the first moment', () => {
    expect(source('../../main.tsx')).toMatch(/^startInstallOffer\(\);$/m);
  });

  it('is not closed by a tap outside, and never opens over another dialog', () => {
    // It opens unasked: on a phone, the tap that closed it from the backdrop would also land on
    // whatever lies under it. And Chrome's event can arrive in the middle of a form.
    const prompt = source('./InstallAppPrompt.tsx');
    expect(prompt).toContain('dismissOnOutsideClick={false}');
    expect(prompt).toMatch(/anotherDialogOpen\(\)\) return;/);
  });

  it('is drawn in AppShell, so only a signed-in person inside ECMS is asked', () => {
    expect(source('../layout/AppShell.tsx')).toContain('<InstallAppPrompt />');
    // Not the sign-in page, the portals or the public application form.
    expect(source('./App.tsx')).not.toContain('InstallAppPrompt');
  });
});
