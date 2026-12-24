// «العملاء» and one client's page, proven against what they render (design §5.1, §5.2, §10): the
// register's columns and what each cell says, the gate on every write, the waiting rows with the
// lists that did not answer, a client's links in each of their three states, and its form.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { MARKETING_CLIENT_MAX_LINKS } from '@ecms/contracts';
import { clientKey, clientListKey, unlinkedRowsKey, wholeListKey } from '../api/marketing-keys';
import { ClientFormDialog } from '../components/ClientFormDialog';
import {
  ar,
  client,
  clientDetail,
  headings,
  pageOf,
  renderScreen,
  rowOf,
  text,
  waitingRow,
} from '../screen-fixtures';
import { ClientDetailPage } from './ClientDetailPage';
import { ClientsPage } from './ClientsPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const PAPERS = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../components/ClientPapers.tsx'),
  'utf8',
);
const VIEW = 'marketingClient.view';
const EDIT = 'marketingClient.edit';
const CREATE = 'marketingClient.create';
const FIRST_PAGE = clientListKey({ page: 1, pageSize: 25, isActive: true });

const register = (keys: string[], clients = [client()]): string =>
  renderScreen({
    element: <ClientsPage />,
    route: '/marketing/clients',
    path: '/marketing/clients',
    keys,
    seed: [[FIRST_PAGE, pageOf(clients)]],
  });

describe('the client register', () => {
  it('says of each client its code, name, kind, the lists it is in and whether it is in use', () => {
    const html = register(
      [VIEW],
      [client(), client({ id: 'c-2', code: 'CL-00002', linkedSources: [] })],
    );
    expect(headings(html)).toEqual([
      ar('marketing.clients.fields.code'),
      ar('marketing.clients.fields.name'),
      ar('marketing.clients.fields.kind'),
      ar('marketing.clients.fields.links'),
      ar('common.status'),
    ]);
    const cells = rowOf(html, 'CL-00001');
    expect(cells[0]).toContain('dir="ltr"');
    expect(text(cells[1] ?? '')).toBe('بنك النيل التجريبي');
    expect(text(cells[2] ?? '')).toBe(ar('marketing.kinds.bank'));
    expect(cells[3]).toContain(ar('marketing.sources.operationsBank'));
    expect(cells[3]).toContain(ar('marketing.sources.atmBank'));
    expect(text(cells[4] ?? '')).toBe(ar('marketing.status.active'));
    expect(text(rowOf(html, 'CL-00002')[3] ?? '')).toBe('—');
  });

  it('offers a new client to who may add one, and to nobody else', () => {
    expect(register([VIEW, CREATE])).toContain(ar('marketing.clients.create'));
    expect(register([VIEW, EDIT])).not.toContain(ar('marketing.clients.create'));
  });

  it('sends a reader with no client yet to the rows waiting in the other lists', () => {
    const html = register([VIEW], []);
    expect(html).toContain(ar('marketing.clients.empty'));
    expect(html).toContain(ar('marketing.clients.emptyHint'));
  });
});

describe('the rows waiting to be linked', () => {
  const waiting = (keys: string[], over: object = {}): string =>
    renderScreen({
      element: <ClientsPage />,
      route: '/marketing/clients',
      path: '/marketing/clients?tab=linking',
      keys,
      seed: [
        [
          unlinkedRowsKey(),
          {
            rows: [
              waitingRow(),
              waitingRow({
                source: 'atmBank',
                sourceId: 'ab-9',
                name: { ar: 'بنك النيل التجريبي', en: 'Sample Nile Bank' },
                suggestedClient: {
                  id: 'c-1',
                  code: 'CL-00001',
                  name: { ar: 'بنك النيل التجريبي', en: 'Sample Nile Bank' },
                  version: 4,
                },
              }),
            ],
            unavailable: [],
            ...over,
          },
        ],
      ],
    });

  it('offers a link to who may edit a client, and a new client to who may add one', () => {
    const both = waiting([VIEW, EDIT, CREATE]);
    expect(both).toContain('data-marketing-suggested="CL-00001"');
    expect(both).toContain(ar('marketing.linking.toOther'));
    expect(both).toContain(ar('marketing.linking.asNew'));
    const reader = waiting([VIEW]);
    expect(reader).toContain('بنك الواحة التجريبي');
    for (const act of ['toOther', 'asNew'] as const) {
      expect(reader).not.toContain(ar(`marketing.linking.${act}`));
    }
    expect(reader).not.toContain('data-marketing-suggested');
  });

  it('names the row on each of its buttons, the suggested client’s too', () => {
    const html = waiting([VIEW, EDIT, CREATE]);
    const suggested = ar('marketing.linking.toSuggested', {
      client: 'بنك النيل التجريبي — CL-00001',
    });
    expect(html).toContain(`aria-label="${suggested} — بنك النيل التجريبي"`);
    expect(html).toContain(`aria-label="${ar('marketing.linking.asNew')} — بنك الواحة التجريبي"`);
  });

  it('names a list that did not answer, and never says all is linked then', () => {
    const html = waiting([VIEW], { rows: [], unavailable: ['goldCompany'] });
    expect(html).toContain(ar('marketing.sources.goldCompany'));
    expect(html).toContain(ar('marketing.linking.emptyPart'));
    expect(html).not.toContain(ar('marketing.linking.empty'));
    expect(waiting([VIEW], { rows: [] })).toContain(ar('marketing.linking.empty'));
  });
});

describe('one client’s page', () => {
  const page = (keys: string[], detail = clientDetail()): string =>
    renderScreen({
      element: <ClientDetailPage />,
      route: '/marketing/clients/:id',
      path: '/marketing/clients/c-1',
      keys,
      seed: [
        [clientKey('c-1'), detail],
        [wholeListKey('paperKinds'), []],
      ],
    });

  it('says of each link its row’s name, or why there is none — a silent list is no deletion', () => {
    const html = page([VIEW]);
    const link = (state: string): string =>
      text(html.slice(html.indexOf(`data-client-link="${state}"`)).split('</li>')[0] ?? '');
    expect(link('linked')).toContain('بنك النيل');
    expect(link('missing')).toContain(ar('marketing.clients.links.state.missing'));
    expect(link('missing')).toContain(ar('marketing.sources.atmBank'));
    expect(link('unavailable')).toContain(ar('marketing.clients.links.state.unavailable'));
  });

  it('offers no write to a reader', () => {
    const reader = page([VIEW]);
    const editor = page([VIEW, EDIT]);
    for (const act of [
      'marketing.clients.edit',
      'marketing.clients.links.add',
      'marketing.clients.papers.add',
    ]) {
      expect(reader, act).not.toContain(ar(act));
      expect(editor, act).toContain(ar(act));
    }
    expect(reader).not.toContain(`${ar('marketing.clients.links.remove')} —`);
    // Every link can be let go, the one whose row is deleted first of all.
    expect(editor.split(`aria-label="${ar('marketing.clients.links.remove')} —`)).toHaveLength(4);
  });

  it('takes no more links than the contract does, and says so', () => {
    const links = Array.from({ length: MARKETING_CLIENT_MAX_LINKS }, (_, n) => ({
      source: 'operationsBank' as const,
      sourceId: `ob-${String(n)}`,
      name: { ar: `بنك ${String(n)}`, en: `Bank ${String(n)}` },
      isActive: true,
      state: 'linked' as const,
    }));
    const html = page([VIEW, EDIT], clientDetail({ links }));
    expect(html).toContain('data-client-links-full');
    expect(html).not.toContain(ar('marketing.clients.links.add'));
  });

  it('asks for a paper’s kind on a list that opens with the dialog, and again for one that failed', () => {
    // The add dialog is drawn only once opened, so its words are read from the wrapper.
    expect(PAPERS).toContain('if (kinds.isError) void kinds.refetch();');
    expect(PAPERS).toContain("t('marketing.clients.papers.noKinds')");
    expect(PAPERS).toContain("t('marketing.clients.papers.kindsFailed')");
  });

  it('warns that whoever sees the client opens its papers', () => {
    expect(page([VIEW])).toContain(ar('marketing.clients.papers.caption', { size: '10' }));
  });
});

describe('the client form', () => {
  const form = (props: Partial<Parameters<typeof ClientFormDialog>[0]>): string =>
    renderScreen({
      element: <ClientFormDialog open onClose={() => undefined} client={null} {...props} />,
      route: '/',
      path: '/',
      keys: [VIEW, EDIT, CREATE],
    });

  it('opens a new client from a waiting row, with its name and kind, saying where it is from', () => {
    const html = form({ row: waitingRow() });
    expect(html).toContain('value="بنك الواحة التجريبي"');
    expect(html).toContain('value="Sample Oasis Bank"');
    expect(html).toMatch(/<option value="bank" selected="">/u);
    expect(html).toContain(
      ar('marketing.linking.fromRow', {
        name: 'بنك الواحة التجريبي',
        source: ar('marketing.sources.operationsBank'),
      }),
    );
    expect(html).not.toContain(ar('marketing.clients.fields.isActive'));
  });

  it('retires only a client that exists', () => {
    const html = form({ client: clientDetail() });
    expect(html).toContain(ar('marketing.clients.fields.isActive'));
    expect(html).toContain('value="منى سالم"');
    expect(html).toContain('CL-00001');
  });
});
