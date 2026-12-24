// The procurement policy's page (P3 plan §9.4): its title is the sidebar row's, one read serves both
// cards, a read that failed or was refused is said under the title, and one that fails under an open
// page takes neither card away, nor what is typed in it. What each card does is its own spec's
// (`quotation-bands-card.spec.tsx`, `signatories-card.spec.tsx`).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import type * as BandsCardModule from '../components/QuotationBandsCard';
import type * as SignatoriesCardModule from '../components/SignatoriesCard';
import { ErrorCodes, type AdministrationProcurementPolicyDto } from '@ecms/contracts';
import { ApiError } from '../../../shared/lib/api-client';
import { errorMessage } from '../../../shared/lib/errors';
import { ar, renderScreen, text } from '../screen-fixtures';
import { procurementPolicyKey } from '../api/administration-keys';
import { QuotationBandsCard } from '../components/QuotationBandsCard';
import { SignatoriesCard } from '../components/SignatoriesCard';
import { ProcurementPolicyPage } from './ProcurementPolicyPage';

vi.mock('../components/QuotationBandsCard', async (importOriginal) => {
  const actual = await importOriginal<typeof BandsCardModule>();
  return { ...actual, QuotationBandsCard: vi.fn(actual.QuotationBandsCard) };
});
vi.mock('../components/SignatoriesCard', async (importOriginal) => {
  const actual = await importOriginal<typeof SignatoriesCardModule>();
  return { ...actual, SignatoriesCard: vi.fn(actual.SignatoriesCard) };
});

const HERE = dirname(fileURLToPath(import.meta.url));
const SOURCE = readFileSync(join(HERE, 'ProcurementPolicyPage.tsx'), 'utf8');
const P = 'administration.procurementPolicy';
const POLICY: AdministrationProcurementPolicyDto = {
  version: 4,
  quotationBands: [
    { upTo: 5000, minimumQuotations: 1, approvalBand: 2, chains: [] },
    { upTo: null, minimumQuotations: 3, approvalBand: 1, chains: [] },
  ],
  signatories: [
    { role: 'procurementOfficer', title: 'مسؤول المشتريات', name: 'اسم أول' },
    { role: 'procurementManager', title: 'مدير المشتريات', name: null },
    { role: 'affairsManager', title: 'مدير الشئون الإدارية', name: null },
  ],
};

const render = ({
  policy = POLICY,
  failure,
}: { policy?: AdministrationProcurementPolicyDto | null; failure?: Error } = {}): string =>
  renderScreen({
    element: <ProcurementPolicyPage />,
    route: '/administration/procurement-policy',
    path: '/administration/procurement-policy',
    keys: ['administrationProcurementPolicy.manage'],
    seed: policy === null ? [] : [[procurementPolicyKey(), policy]],
    ...(failure === undefined ? {} : { failing: [procurementPolicyKey()], failure }),
  });

const titled = (html: string): void => {
  expect(html).toMatch(
    new RegExp(`<h1[^>]*>${ar('administration.nav.procurementPolicy')}</h1>`, 'u'),
  );
  expect(html).toContain('href="/administration"');
};

describe('the procurement policy’s page', () => {
  it('is titled as its row, its crumbs the module and itself, with the bands above who signs', () => {
    const html = render();
    titled(html);
    const crumbs = /<nav[^>]*aria-label="breadcrumb"[\s\S]*?<\/nav>/u.exec(html)?.[0] ?? '';
    expect(text(crumbs)).toContain(ar('administration.module.title'));
    expect(text(crumbs)).toContain(ar('administration.nav.procurementPolicy'));
    const bands = html.indexOf(`>${ar(`${P}.bands.title`)}<`);
    expect(bands).toBeGreaterThan(-1);
    expect(html.indexOf(`>${ar(`${P}.signatories.title`)}<`)).toBeGreaterThan(bands);
  });

  it('draws both cards from the one read, each with a form and a Save of its own', () => {
    const from = Date.now();
    const html = render();
    const bands = vi.mocked(QuotationBandsCard).mock.lastCall?.[0];
    expect(bands?.policy).toBe(POLICY);
    const signatories = vi.mocked(SignatoriesCard).mock.lastCall?.[0];
    expect(signatories?.signatories).toBe(POLICY.signatories);
    // With when it was read: the same policy read again is how a saver learns that a save that failed
    // stored nothing, or that their names were undone.
    expect(bands?.readAt).toBeGreaterThanOrEqual(from);
    expect(signatories?.readAt).toBe(bands?.readAt);
    expect(html.match(/<form\b/gu)).toHaveLength(2);
    expect(html.match(/type="submit"/gu)).toHaveLength(2);
  });

  it('says it is loading under the title', () => {
    const html = render({ policy: null });
    titled(html);
    expect(html).not.toContain('<form');
    expect(html).not.toContain(ar('common.retry'));
  });

  it.each([
    ['one that failed', new ApiError(ErrorCodes.INTERNAL, 'server english', 500)],
    [
      'one refused to a holder at one branch',
      new ApiError(ErrorCodes.FORBIDDEN, 'server english', 403),
    ],
  ])('says a read it has nothing in place of — %s', (_name, failure) => {
    const html = render({ policy: null, failure });
    titled(html);
    expect(html).toContain(errorMessage(failure, 'ar'));
    expect(html).toContain(ar('common.retry'));
    expect(html).not.toContain('<form');
    // No press runs here, so what the retry does is held from the source.
    expect(SOURCE).toContain('<ErrorState error={error} onRetry={() => void refetch()} />');
  });

  it('keeps both cards when a read under them fails', () => {
    const html = render({ failure: new ApiError(ErrorCodes.INTERNAL, 'server english', 500) });
    expect(html.match(/<form\b/gu)).toHaveLength(2);
    expect(html).not.toContain(ar('common.retry'));
  });
});
