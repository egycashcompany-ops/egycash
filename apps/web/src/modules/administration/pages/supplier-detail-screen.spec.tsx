// One supplier's record and its documents card, proven against what they render (design §13.6 B,
// §11.4–§11.5): the supplier's name as the title, under the module, the register and its code; its
// facts — the phone whole on this page, the registration numbers left to right, the categories by
// name, a dash for what is not set, no VAT status; the tax-number warning, never a block; the edit
// offered to the edit key alone, as the register's own form; the papers with their scan states —
// open, waiting, blocked, gone — filed and removed by a writer only, a file of another type refused
// before it is sent; a plain page that grows down and fits a phone's width, mounted afresh for each
// supplier, loading through the shared panel, and a record gone shown as the shared error panel.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { supplierKey } from '../api/administration-keys';
import { ar, renderScreen, text } from '../screen-fixtures';
import { paper, supplierDetail } from '../supplier-fixtures';
import { paperTypeAllowed } from '../../../shared/ui/RecordPapers';
import { SUPPLIER_PAPER_RULES } from '../components/SupplierDocuments';
import { SupplierDetailPage } from './SupplierDetailPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'SupplierDetailPage.tsx'), 'utf8');
const DOCUMENTS = readFileSync(join(HERE, '../components/SupplierDocuments.tsx'), 'utf8');
// The card itself, shared since a client of Marketing's holds papers the same way.
const CARD = readFileSync(join(HERE, '../../../shared/ui/RecordPapers.tsx'), 'utf8');
// The dialog that shows a paper, one for the module's files since P3.W2.
const VIEWER = readFileSync(join(HERE, '../../../shared/ui/StoredFileViewer.tsx'), 'utf8');
const QUERIES = readFileSync(join(HERE, '../api/suppliers-queries.ts'), 'utf8');

const NOUR = supplierDetail();

const render = (
  keys: string[] = ['administrationSupplier.view'],
  seed: readonly (readonly [readonly unknown[], unknown])[] = [[supplierKey('s-1'), NOUR]],
  failing: readonly (readonly unknown[])[] = [],
): string =>
  renderScreen({
    element: <SupplierDetailPage />,
    route: '/administration/suppliers/:id',
    path: '/administration/suppliers/s-1',
    keys,
    seed,
    failing,
  });

/** The `<dd>` under the `<dt>` that says `label`. */
const fact = (html: string, label: string): string => {
  const at = html.indexOf(`>${label}</dt>`);
  expect(at, label).toBeGreaterThan(-1);
  const dd = /<dd\b[^>]*>([\s\S]*?)<\/dd>/u.exec(html.slice(at));
  return dd?.[0] ?? '';
};

/** The documents card's row for one paper, as markup. */
const paperRow = (html: string, attachmentId: string): string => {
  const at = html.indexOf(`data-supplier-paper="${attachmentId}"`);
  expect(at, attachmentId).toBeGreaterThan(-1);
  return html.slice(at, html.indexOf('</li>', at));
};

describe('the supplier’s record', () => {
  it('is a plain page that grows down, titled with the supplier, under the module, the register and its code', () => {
    expect(SOURCE).toContain('<PageContainer>');
    expect(SOURCE).not.toContain('fullHeight');
    const html = render();
    expect(html).toMatch(/<h1[^>]*>شركة النور للأدوات المكتبية<\/h1>/u);
    expect(html).toContain('href="/administration"');
    expect(html).toContain('href="/administration/suppliers"');
    expect(text(html)).toContain('SUP-00001');
  });

  it('fits a phone’s width — one column of zero minimum — and is mounted afresh for each supplier', () => {
    // An implicit track grows to a paper row's unwrapped length and pushed every card off a
    // 390 px screen; `grid-cols-1` is `minmax(0, 1fr)`.
    expect(SOURCE).toContain('<div className="grid grid-cols-1 gap-4 lg:grid-cols-3">');
    // A dialog left open across Back or Forward must not act on the supplier now shown.
    expect(SOURCE).toContain('return <SupplierRecord key={id} id={id} />;');
  });

  it('shows the facts — the phone whole here, the numbers left to right, the categories by name', () => {
    const html = render();
    // A code too: its cell keeps the page's side, and only the code reads left to right.
    for (const label of ['columns.code', 'fields.taxNumber', 'fields.commercialRegistry']) {
      const dd = fact(html, ar(`administration.suppliers.${label}`));
      expect(dd, label).toMatch(
        /^<dd class="[^"]*font-mono"><span dir="ltr">[^<]+<\/span><\/dd>$/u,
      );
    }
    expect(text(fact(html, ar('administration.suppliers.fields.phone')))).toBe('01012345678');
    // The phone is isolated left to right inside a cell that keeps the page's side.
    expect(fact(html, ar('administration.suppliers.fields.phone'))).toMatch(
      /^<dd class="[^"]*">\s*<span dir="ltr">01012345678<\/span>/u,
    );
    expect(text(fact(html, ar('administration.suppliers.fields.email')))).toBe(
      'sales@alnour.example',
    );
    expect(text(fact(html, ar('administration.suppliers.fields.taxNumber')))).toBe('123-456-789');
    expect(text(fact(html, ar('administration.suppliers.fields.commercialRegistry')))).toBe(
      '98765',
    );
    expect(text(fact(html, ar('administration.suppliers.fields.nameEn')))).toBe(
      'Al Nour Office Supplies',
    );
    const categories = fact(html, ar('administration.suppliers.fields.categories'));
    expect(categories).toContain('>الأحبار<');
    expect(categories).toContain('>الورق<');
    expect(text(fact(html, ar('administration.suppliers.fields.notes')))).toBe('—');
    expect(html).toContain(ar('administration.status.active'));
  });

  it('writes an empty fact’s dash on the page’s side — never turned left to right', () => {
    const html = render(undefined, [
      [supplierKey('s-1'), supplierDetail({ email: null, commercialRegistry: null })],
    ]);
    for (const label of [
      ar('administration.suppliers.fields.email'),
      ar('administration.suppliers.fields.commercialRegistry'),
    ]) {
      const dd = fact(html, label);
      expect(text(dd), label).toBe('—');
      expect(dd, label).not.toContain('dir="ltr"');
    }
  });

  it('lists the contact people, each with the phone and e-mail they were given', () => {
    const html = render();
    expect(html).toContain(ar('administration.suppliers.contacts.title'));
    expect(html.match(/data-supplier-contact=""/gu)).toHaveLength(1);
    expect(html).toContain('هشام فؤاد');
    expect(html).toContain('مدير المبيعات');
    expect(html).toContain('01198765432');
    const none = render(undefined, [[supplierKey('s-1'), supplierDetail({ contacts: [] })]]);
    expect(none).toContain(ar('administration.suppliers.contacts.none'));
  });

  it('shows no VAT status — it has no values until OD-29 gives them', () => {
    expect(SOURCE).not.toContain('vatStatus');
  });

  it('warns when other suppliers hold its tax number — each a link, a retired one marked — and blocks nothing', () => {
    expect(render()).not.toContain('data-supplier-tax-warning');
    const shared = supplierDetail({
      taxNumberMatches: [
        {
          id: 's-7',
          code: 'SUP-00007',
          name: { ar: 'فرع النور', en: 'Nour branch' },
          isActive: true,
        },
        {
          id: 's-3',
          code: 'SUP-00003',
          name: { ar: 'النور القديمة', en: 'Old Nour' },
          isActive: false,
        },
      ],
    });
    const html = render(
      ['administrationSupplier.view', 'administrationSupplier.edit'],
      [[supplierKey('s-1'), shared]],
    );
    expect(html).toMatch(/<div role="status" data-supplier-tax-warning=""/u);
    expect(html).toContain(ar('administration.suppliers.taxNumberShared.title'));
    expect(html).toContain('href="/administration/suppliers/s-7"');
    expect(html).toContain('href="/administration/suppliers/s-3"');
    expect(text(html)).toContain(`النور القديمة (${ar('administration.status.inactive')})`);
    // Links in a tinted notice are written as the other notices write theirs.
    const link = /<a\b[^>]*suppliers\/s-7"[^>]*>/u.exec(html)?.[0] ?? '';
    expect(link).toContain('class="font-medium underline"');
    // The edit is still offered: a shared number holds nothing back.
    expect(html).toContain(`>${ar('administration.suppliers.edit')}<`);
  });

  it('offers the edit to the edit key alone — the register’s own form, not a route', () => {
    expect(render()).not.toContain(`>${ar('administration.suppliers.edit')}<`);
    expect(render(['administrationSupplier.view', 'administrationSupplier.edit'])).toContain(
      ar('administration.suppliers.edit'),
    );
    expect(SOURCE).not.toMatch(/navigate\(['`]edit/u);
    expect(SOURCE).toContain('onClick={() => setEditing(supplier)}');
    expect(SOURCE).toContain('<SupplierFormDialog');
    expect(SOURCE).toContain('supplier={editing}');
  });

  it('loads through the shared panel, and shows a record it cannot read as the shared error panel', () => {
    expect(SOURCE).toContain('<LoadingState />');
    expect(SOURCE).not.toContain('Skeleton');
    expect(render(undefined, [])).toContain(ar('common.loading'));
    const failed = render(undefined, [], [supplierKey('s-1')]);
    expect(failed).toContain(ar('common.error.title'));
    expect(failed).toContain(ar('common.retry'));
  });
});

describe('the documents card (OD-11 A)', () => {
  it('lists each paper with what it is, its file, its size and its day', () => {
    const html = render();
    expect(html).toContain(ar('administration.suppliers.papers.title'));
    // The caption's limit in the reader's digits, as each row's size is.
    expect(html).toContain(ar('administration.suppliers.papers.caption', { size: '10' }));
    const row = paperRow(html, 'a-1');
    expect(row).toContain('السجل التجاري');
    // The label takes its own direction, so a truncated Arabic label loses its end, not its start —
    // on a child that cuts itself, so the line keeps the page's side, above the file's name.
    expect(row).toMatch(
      /<p class="flex [^"]*"><span dir="auto" class="min-w-0 truncate">السجل التجاري<\/span><\/p>/u,
    );
    expect(row).not.toMatch(/<p [^>]*dir=/u);
    expect(row).toContain('registry.pdf');
    expect(text(row)).toContain(ar('administration.suppliers.papers.size.kb', { size: '240' }));
  });

  it('opens a clean paper, and none that is being scanned, blocked or gone — each saying so', () => {
    const open = `aria-label="${ar('administration.suppliers.papers.open')} — `;
    const html = render(undefined, [
      [
        supplierKey('s-1'),
        supplierDetail({
          attachments: [
            paper(),
            paper({ attachmentId: 'a-2', label: 'البطاقة الضريبية', scanStatus: 'pending' }),
            paper({ attachmentId: 'a-3', label: 'صورة', scanStatus: 'blocked' }),
            paper({ attachmentId: 'a-4', label: 'عقد', scanStatus: null }),
            paper({ attachmentId: 'a-5', label: 'خطاب', scanStatus: 'unscanned' }),
          ],
        }),
      ],
    ]);
    expect(paperRow(html, 'a-1')).toContain(open);
    expect(paperRow(html, 'a-5')).toContain(open);
    expect(paperRow(html, 'a-2')).not.toContain(open);
    expect(paperRow(html, 'a-2')).toContain(ar('administration.suppliers.papers.scan.pending'));
    expect(paperRow(html, 'a-3')).not.toContain(open);
    expect(paperRow(html, 'a-3')).toContain(ar('administration.suppliers.papers.scan.blocked'));
    expect(paperRow(html, 'a-4')).not.toContain(open);
    expect(paperRow(html, 'a-4')).toContain(ar('administration.suppliers.papers.scan.unavailable'));
  });

  it('reads the record again with backoff while a paper is being scanned, and maps a 422 to that', () => {
    expect(QUERIES).toContain('refetchInterval: (query) =>');
    // The wait is measured from when a paper was first seen pending (`nextScanWait`), in time.
    expect(QUERIES).toContain(
      'nextScanWait(query.state.data?.attachments, now, scanWaits.get(query))',
    );
    expect(QUERIES).toContain('scanRecheckDelay(query.state.data?.attachments, now - wait.since)');
    expect(QUERIES).not.toContain('dataUpdateCount');
    expect(VIEWER).toContain('error instanceof ApiError && error.status === 422');
    expect(CARD).toContain('if (isScanRefusal(error)) onScanPending();');
  });

  it('shows the bytes through an object URL — a photo inline, a PDF in a frame — never a files listing', () => {
    expect(CARD).toContain('<StoredFileViewer');
    expect(VIEWER).toContain('URL.createObjectURL(blob)');
    expect(VIEWER).toContain("file.mime === 'application/pdf'");
    expect(VIEWER).toContain('<iframe');
    // The bytes come through the module's own paper route, never a `/platform/files` read (§11.4).
    const code = `${DOCUMENTS}\n${CARD}\n${VIEWER}`
      .split('\n')
      .filter((line) => !line.trim().startsWith('//'));
    expect(code.join('\n')).not.toContain('/platform/files');
    expect(DOCUMENTS).toContain('fetchSupplierPaper(supplier.id, attachmentId)');
    expect(CARD).toContain("accept={rules.mimes.join(',')}");
    expect(SUPPLIER_PAPER_RULES.mimes).toEqual([
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/webp',
    ]);
  });

  it('offers filing and removing to the edit key alone', () => {
    const add = ar('administration.suppliers.papers.add');
    const remove = `aria-label="${ar('administration.suppliers.papers.remove')} — السجل التجاري"`;
    const reader = render();
    expect(reader).not.toContain(`>${add}<`);
    expect(reader).not.toContain(remove);
    const writer = render(['administrationSupplier.view', 'administrationSupplier.edit']);
    expect(writer).toContain(add);
    expect(writer).toContain(remove);
  });

  it('says when none is filed, and stops offering a twenty-first', () => {
    const none = render(undefined, [[supplierKey('s-1'), supplierDetail({ attachments: [] })]]);
    expect(none).toContain(ar('administration.suppliers.papers.empty'));
    const full = render(
      ['administrationSupplier.view', 'administrationSupplier.edit'],
      [
        [
          supplierKey('s-1'),
          supplierDetail({
            attachments: Array.from({ length: 20 }, (_, i) =>
              paper({ attachmentId: `a-${String(i)}`, label: `مستند ${String(i)}` }),
            ),
          }),
        ],
      ],
    );
    expect(full).toContain('data-supplier-papers-full=""');
    expect(full).not.toContain(`>${ar('administration.suppliers.papers.add')}<`);
  });

  it('refuses a file of another type before sending it — the shared picker checks only the size', () => {
    for (const type of ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']) {
      expect(paperTypeAllowed(SUPPLIER_PAPER_RULES.mimes, { type }), type).toBe(true);
    }
    for (const type of ['text/plain', 'application/msword', 'image/gif', '']) {
      expect(paperTypeAllowed(SUPPLIER_PAPER_RULES.mimes, { type }), type).toBe(false);
    }
    expect(CARD).toContain('onFiles={pick}');
    expect(CARD).toContain('error={wrongType ? t(`${words}.wrongType`) : refusedFile}');
    // The size is said once, by the picker itself: the hint names the kinds only.
    expect(CARD).toContain('hint={t(`${words}.fileHint`)}');
  });

  it('files a paper with what it is and its version, and removes one with its version', () => {
    // Each call on its own: the object holds no brace, so neither match can reach the other call.
    expect(DOCUMENTS).toMatch(/add\.mutateAsync\(\{[^}]*version: supplier\.version[^}]*\}\)/u);
    expect(DOCUMENTS).toMatch(/remove\.mutateAsync\(\{[^}]*version: supplier\.version[^}]*\}\)/u);
    expect(CARD).toContain("key: 'label'");
    expect(CARD).toContain("key: 'file'");
    expect(CARD).toContain('error={failure === null ? null : errorMessage(failure, locale)}');
    expect(CARD).toContain('{errorMessage(failure, locale)}');
  });
});
