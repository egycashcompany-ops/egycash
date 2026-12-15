// «مزامنة» everywhere it is offered — the machine's own page, its side panel on the network, and
// «إعادة المحاولة» in «ما يحتاج إلى إصلاح»: off from the press until the sync has ended, with the
// stage under it. Rendered as static pages (no effects, no requests); the wiring is pinned in source.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { type ItFpMachineDto, type ItFpSyncRequestDto, type Locale } from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { SyncAction } from './fp-signal';

const HERE = dirname(fileURLToPath(import.meta.url));
/** Source with comments stripped and whitespace collapsed: prose satisfies no rule here. */
const source = (file: string): string =>
  readFileSync(join(HERE, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//gu, '')
    .replace(/\{\/\*[\s\S]*?\*\/\}/gu, '')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n')
    .replace(/\s+/gu, ' ');

const NOW = Date.parse('2026-12-01T12:00:00.000Z');

const machine = (over: Partial<ItFpMachineDto> = {}): ItFpMachineDto => ({
  key: '3c7d2a90-5e1b-4f2a-8c6d-0b9e4f1a7c33:1',
  serverId: '3c7d2a90-5e1b-4f2a-8c6d-0b9e4f1a7c33',
  serverName: 'Sample branch',
  serverOnline: true,
  branch: { id: null, name: null },
  name: 'K40 - door 1',
  ip: '10.0.0.21',
  port: 4370,
  role: 'attendance',
  enabled: true,
  serial: null,
  deviceCode: null,
  registered: false,
  model: 'K40',
  firmware: null,
  fpVersion: 10,
  lastSync: null,
  lastScanAt: null,
  live: null,
  capacity: null,
  clock: null,
  people: 0,
  admins: [],
  lastReportAt: '2026-12-01T11:59:58.000Z',
  busy: 0,
  syncRequest: null,
  ...over,
});
const request = (over: Partial<ItFpSyncRequestDto>): ItFpSyncRequestDto => ({
  id: 'c1',
  status: 'waiting',
  message: null,
  createdAt: '2026-12-01T11:59:30.000Z',
  finishedAt: null,
  ...over,
});

const render = (locale: Locale, m: ItFpMachineDto, pressing = false): string =>
  renderToStaticMarkup(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <div className="fps">
          <SyncAction
            m={m}
            solid
            pressing={pressing}
            onSync={() => undefined}
            now={NOW}
            t={(k, p) => translate(locale, k, p)}
            locale={locale}
          >
            {translate(locale, 'it.fp.syncNow')}
          </SyncAction>
        </div>
      </MemoryRouter>
    </QueryClientProvider>,
  );

/** The button's own `disabled` attribute (its classes also name `disabled:` styles). */
const off = (markup: string): boolean =>
  / disabled=""/u.test(/<button[^>]*>/u.exec(markup)?.[0] ?? '');
const stage = (markup: string): string | null => /data-stage="([a-z]+)"/u.exec(markup)?.[1] ?? null;

describe('«Sync now» and its bar', () => {
  for (const locale of ['ar', 'en'] as Locale[]) {
    const t = (k: string, p?: Record<string, string | number>) => translate(locale, k, p);

    it(`with nothing open: the button is on and no bar is shown — ${locale}`, () => {
      const markup = render(locale, machine());
      expect(off(markup)).toBe(false);
      expect(stage(markup)).toBeNull();
    });

    it(`from the press: off, with «waiting for the branch server» under it — ${locale}`, () => {
      const markup = render(locale, machine(), true);
      expect(off(markup)).toBe(true);
      expect(stage(markup)).toBe('waiting');
      expect(markup).toContain(t('it.fp.syncing.waiting'));
      expect(markup).toContain('role="progressbar"');
      expect(markup).toContain(`aria-label="${t('it.fp.syncing.label')}"`);
    });

    it(`after a refresh in the middle of a sync: still off, and says it is syncing — ${locale}`, () => {
      const markup = render(
        locale,
        machine({ busy: 1, syncRequest: request({ status: 'running' }) }),
      );
      expect(off(markup)).toBe(true);
      expect(stage(markup)).toBe('running');
      expect(markup).toContain(t('it.fp.syncing.running'));
    });

    it(`off while anything else is still open on the machine — ${locale}`, () => {
      expect(off(render(locale, machine({ busy: 1 })))).toBe(true);
    });

    it(`once it has ended: on again, «Synced HH:MM», or the branch server’s message — ${locale}`, () => {
      const done = render(
        locale,
        machine({
          syncRequest: request({ status: 'succeeded', finishedAt: '2026-12-01T11:59:50.000Z' }),
        }),
      );
      expect(off(done)).toBe(false);
      expect(stage(done)).toBe('done');
      // Ended: no longer a progress bar to a screen reader — the words say how it ended.
      expect(done).not.toContain('role="progressbar"');
      const failed = render(
        locale,
        machine({
          syncRequest: request({
            status: 'failed',
            message: 'Could not reach 10.0.0.21:4370',
            finishedAt: '2026-12-01T11:59:50.000Z',
          }),
        }),
      );
      expect(stage(failed)).toBe('failed');
      expect(failed).toContain('Could not reach 10.0.0.21:4370');
      expect(failed).not.toContain('role="progressbar"');
      // Long after it ended, the line above the buttons says it; the bar is gone.
      const old = render(
        locale,
        machine({
          syncRequest: request({ status: 'succeeded', finishedAt: '2026-12-01T11:00:00.000Z' }),
        }),
      );
      expect(stage(old)).toBeNull();
      for (const markup of [done, failed]) expect(markup).not.toMatch(/it\.fp\.[A-Za-z_.]+/u);
    });
  }
});

describe('the wiring, pinned', () => {
  const floor = source('fp-floor.tsx');
  const tickets = floor.slice(floor.indexOf('export const Tickets'), floor.indexOf('export const', floor.indexOf('export const Tickets') + 1));
  const panel = source('fp-branches.tsx');
  const page = source('../pages/FingerprintMachinePage.tsx');
  const network = source('../pages/FingerprintMachinesPage.tsx');
  const api = source('../api/fingerprint-fleet-api.ts');

  it('the machine page’s «Sync now» is the guarded button with its bar', () => {
    expect(page).toContain(
      "<SyncAction m={m} solid pressing={busy('sync')} disabled={!reachable} onSync={() => void ask({ kind: 'sync', machineKey: m.key })}",
    );
    expect(page).not.toMatch(/<FpsButton solid icon=\{<SyncIcon/u);
  });

  it('the side panel’s «Sync now» is the guarded button, with the bar under its actions', () => {
    expect(panel).toMatch(
      /<SyncButton m=\{m\} solid pressing=\{syncing\} disabled=\{!st\.online\} onSync=\{\(\) => onSync\(m\)\} ?>/u,
    );
    expect(panel).toContain('<SyncBar m={m} pressing={syncing} now={now} t={t} locale={locale} />');
  });

  it('on the machine’s own page, «Try again» is guarded but leaves the bar to «Sync now»', () => {
    expect(page).toMatch(/<Tickets issues=\{issues\} [^]*?pressing=\{presses\.pressing\} [^]*? here t=\{t\} \/>/u);
    // «Things to fix» (Tickets): the guarded button, with no bar of its own.
    expect(tickets).toContain('<SyncButton m={m} small pressing={pressing(`sync:${m.key}`)} onSync={() => onSync(m)}>');
    expect(tickets).not.toMatch(/<SyncAction /u);
  });

  it('«Try again» in «Things to fix» is the same guarded button, on both pages', () => {
    expect(tickets).toMatch(/a\.fix === 'sync' && m && canOperate && m\.serverOnline && m\.role !== 'enroll' \? \( <SyncButton /u);
    for (const p of [page, network])
      expect(p).toMatch(/<Tickets issues=\{[a-zA-Z]+\} [^]*?pressing=\{presses\.pressing\}/u);
  });

  it('follows an open sync every 2 seconds and stops once it has ended', () => {
    expect(api).toContain(
      "queryKey: [...KEY, 'machine', key], queryFn: () => getMachine(key), enabled: open,",
    );
    expect(api).toContain('return syncOpen(r) ? 2_000 : false;');
    expect(api).toContain('const follow = useSyncFollow(m.key, syncOpen(m.syncRequest));');
    // The cadence itself is run against TanStack's observer in api/fingerprint-fleet-follow.spec.ts.
    expect(api).toContain(
      'export const useSyncFollow = (key: string, open: boolean) => useQuery(syncFollowOptions(key, open));',
    );
  });

  it('each press is held by its own machine and kind, not by the page’s one mutation', () => {
    // A second press (another machine, «Set clock») must not turn the first one's button back on.
    expect(network).toMatch(
      /await presses\.press\(`\$\{kind\}:\$\{m\.key\}`, \(\) => command\.mutateAsync\(\{ kind, machineKey: m\.key \}\),? \);/u,
    );
    expect(network).toContain('syncing={m !== null && presses.pressing(`sync:${m.key}`)}');
    expect(page).toContain(
      'const c = await presses.press(`${body.kind}:${body.machineKey}`, () => command.mutateAsync(body));',
    );
    expect(page).toContain('const busy = (kind: string) => presses.pressing(`${kind}:${m.key}`);');
    for (const p of [network, page]) {
      expect(p).toContain('pressing={presses.pressing}');
      expect(p).not.toMatch(/command\.variables/u);
    }
  });

  it('a refused press is toasted once, by the page — never also by the global notifier', () => {
    const hook = api.slice(api.indexOf('export const useFleetCommand'));
    expect(hook).toMatch(
      /^export const useFleetCommand = \(\) => \{ const qc = useQueryClient\(\); return useMutation\(\{ mutationFn: createCommand, onError: pageOwnsTheError,/u,
    );
    // Every press on these pages catches its failure and toasts it itself.
    expect(network.match(/command\.mutateAsync\(/gu)?.length).toBe(2);
    expect(page.match(/command\.mutateAsync\(/gu)?.length).toBe(1);
  });

  it('a refused press says «not yet» with the seconds left, where Sync and Set clock are pressed', () => {
    expect(network).toContain("if (wait !== null) toast.warning(t('it.fp.cooldown.title'), wait);");
    expect(network).toMatch(/const run = async[^]*?toastFailure\(e, t, locale\);/u);
    expect(page).toMatch(/const ask: Ask = async[^]*?toastFailure\(e, t, locale\);/u);
  });
});
