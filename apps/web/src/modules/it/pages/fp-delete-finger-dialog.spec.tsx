// «حذف بصمة» on a machine's page: the person's ⋯ menu offers it beside «Delete» to a holder of
// itFingerprint.manage (an admin's row too), off while the machine can't be reached; the dialog
// picks a finger or all of them and says what goes; then the branch server's answer — «Deleted N,
// M left» or its own refusal, as it says it. Rendered as static pages; the wiring pinned in source.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ItFpCommandDto, type ItFpMachineDto, type Locale } from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { uiSlice } from '../../../store/uiSlice';
import { translate } from '../../../platform/localization/i18n';
import { deleteFingerConfirm, deleteFingerDone } from '../lib/fp-delete-finger';
import { DeleteFingerDialog, DeleteFingerProgress } from './FingerprintMachinePage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const HERE = dirname(fileURLToPath(import.meta.url));
/** Source with comments stripped and whitespace collapsed: prose satisfies no rule here. */
const source = (file: string): string =>
  readFileSync(join(HERE, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//gu, '')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n')
    .replace(/\s+/gu, ' ');

const m = {
  key: '7e2b9c14-3d5a-4f6e-9b1c-2a8d0e4f6c55:1',
  name: 'K40 - Front door',
  ip: '10.0.0.31',
} as ItFpMachineDto;
const person = { id: '4821', name: 'Sample person' };
const command = (over: Partial<ItFpCommandDto>): ItFpCommandDto =>
  ({
    id: 'c1',
    kind: 'delete_finger',
    status: 'waiting',
    message: null,
    result: null,
    userId: '4821',
    ...over,
  }) as ItFpCommandDto;

const wrap = (locale: Locale, node: JSX.Element): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter>{node}</MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};
const tOf = (locale: Locale) => (k: string, p?: Record<string, string | number>) =>
  translate(locale, k, p);
const buttons = (markup: string): { label: string; off: boolean }[] =>
  [...markup.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/gu)].map((x) => ({
    label: (x[2] ?? '').replace(/<[^>]+>/gu, '').trim(),
    off: / disabled=""/u.test(x[1] ?? ''),
  }));

describe('«Delete fingerprint» — the dialog', () => {
  for (const locale of ['ar', 'en'] as Locale[]) {
    const t = tOf(locale);
    it(`offers every finger and «All fingerprints», with Delete off until one is chosen — ${locale}`, () => {
      const markup = wrap(
        locale,
        <DeleteFingerDialog
          m={m}
          person={person}
          reachable
          onClose={() => undefined}
          t={t}
          locale={locale}
          onAsk={async () => null}
        />,
      );
      expect(markup).toContain(t('it.fp.m.delFinger.title', { name: 'Sample person' }));
      // The same picker as «Register fingerprint»: ten fingers, each a button with its name.
      for (const f of [0, 4, 5, 9])
        expect(markup).toContain(
          `aria-label="${t(f < 5 ? 'it.fp.m.enrol.left' : 'it.fp.m.enrol.right')} · ${t(`it.fp.finger.${f}`)}"`,
        );
      expect((markup.match(/class="fp-finger group"/gu) ?? []).length).toBe(10);
      const list = buttons(markup);
      expect(list.find((b) => b.label === t('it.fp.m.delFinger.all'))?.off).toBe(false);
      expect(list.find((b) => b.label === t('it.fp.m.delFinger.button'))?.off).toBe(true);
      expect(markup).toContain(t('it.fp.m.delFinger.pickFirst'));
      expect(markup).not.toMatch(/it\.fp\.[A-Za-z_.]+/u);
    });

    it(`once a finger is chosen: says what goes, and Delete is on — unless the machine can't be reached — ${locale}`, () => {
      const open = (reachable: boolean) =>
        wrap(
          locale,
          <DeleteFingerDialog
            m={m}
            person={person}
            reachable={reachable}
            onClose={() => undefined}
            t={t}
            locale={locale}
            onAsk={async () => null}
            initialChoice={6}
          />,
        );
      const on = open(true);
      expect(on).toContain(deleteFingerConfirm(6, person, m.name, t));
      expect(on).toContain(`aria-label="${t('it.fp.m.enrol.right')} · ${t('it.fp.finger.6')}"`);
      expect(on).toMatch(
        /aria-pressed="true"[^>]*aria-label="[^"]+"|aria-label="[^"]+"[^>]*aria-pressed="true"/u,
      );
      expect(buttons(on).find((b) => b.label === t('it.fp.m.delFinger.button'))?.off).toBe(false);
      expect(on).not.toContain(t('it.fp.m.enrol.why.offline'));
      const off = open(false);
      expect(buttons(off).find((b) => b.label === t('it.fp.m.delFinger.button'))?.off).toBe(true);
      expect(off).toContain(t('it.fp.m.enrol.why.offline'));
      const all = wrap(
        locale,
        <DeleteFingerDialog
          m={m}
          person={person}
          reachable
          onClose={() => undefined}
          t={t}
          locale={locale}
          onAsk={async () => null}
          initialChoice="all"
        />,
      );
      expect(all).toContain(deleteFingerConfirm('all', person, m.name, t));
      expect(buttons(all).find((b) => b.label === t('it.fp.m.delFinger.all'))).toBeDefined();
      expect(all).toMatch(
        /<button[^>]*aria-pressed="true"[^>]*>[^<]*<\/button>|<button[^>]*aria-pressed="true"/u,
      );
    });

    it(`once sent: waiting, deleting, «Deleted N, M left», or the branch server's refusal as it says it — ${locale}`, () => {
      const show = (c: ItFpCommandDto) =>
        wrap(locale, <DeleteFingerProgress c={c} who="Sample person" t={t} locale={locale} />);
      expect(show(command({ status: 'sent' }))).toContain(t('it.fp.m.delFinger.waiting'));
      expect(show(command({ status: 'running' }))).toContain(t('it.fp.m.delFinger.working'));
      const done = show(command({ status: 'succeeded', result: { fingers: [3], left: [6, 7] } }));
      expect(done).toContain('data-outcome="succeeded"');
      expect(done).toContain(deleteFingerDone({ deleted: 1, left: 2 }, t, locale));
      const old = 'This branch server doesn’t know how to delete_finger. Update it';
      const refused = show(command({ status: 'failed', message: old }));
      expect(refused).toContain(t('it.fp.m.delFinger.refused'));
      // A command the branch server took and never finished may have deleted some: it says only that.
      const unfinished = show(
        command({
          status: 'expired',
          message:
            'The branch server took this but never reported the end (restarted?). Check the machine and ask again.',
        }),
      );
      expect(unfinished).toContain(t('it.fp.m.delFinger.unfinished'));
      expect(unfinished).not.toContain(t('it.fp.m.delFinger.refused'));
      expect(refused).toContain(old);
      for (const markup of [done, refused]) expect(markup).not.toMatch(/it\.fp\.[A-Za-z_.]+/u);
    });
  }
});

describe('the wiring, pinned', () => {
  const page = source('FingerprintMachinePage.tsx');

  it('the ⋯ menu offers it beside Delete, to a manager, for an admin too, off while unreachable', () => {
    const menu = page.slice(page.indexOf('const PeopleTab'), page.indexOf('const PersonDialog'));
    expect(menu).toContain(
      "...(canManage ? [{ label: t('it.fp.action.deleteFinger'), icon: <FingerprintIcon />, danger: true, separated: true, disabled: !reachable, onSelect: () => onDeleteFinger(p) }] : []),",
    );
    // Right before Delete, which stays non-admin only.
    expect(menu.indexOf("t('it.fp.action.deleteFinger')")).toBeLessThan(
      menu.indexOf("t('it.fp.action.delete')"),
    );
    expect(menu).toContain("...(canManage && !p.admin ? [{ label: t('it.fp.action.delete')");
  });

  it('sends one finger or all of them, and follows the command until the branch server answers', () => {
    // The dialog alone — not the Register tab after it, which follows its own commands the same way.
    const dialog = page.slice(
      page.indexOf('export const DeleteFingerDialog'),
      page.indexOf('export const DeleteFingerProgress'),
    );
    expect(dialog).toContain(
      'const made = await onAsk(deleteFingerBody(m.key, person.id, choice));',
    );
    expect(dialog).toContain('const activity = useActivity(m.key);');
    expect(dialog).toContain('activity.data?.commands.find((x) => x.id === sent.id) ?? sent');
    expect(dialog).toContain('disabled={choice === null || !reachable}');
  });
});
