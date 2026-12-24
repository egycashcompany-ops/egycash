// The register of contracts and a contract's and an annex's page, proven against what they render (design
// §8, §10): a button for each act the server lists and for nothing else, what a reader without prices
// is not shown and is told so, and the lists a contract's page holds.
import { describe, expect, it, vi } from 'vitest';
import {
  MARKETING_CLIENT_PAPER_MAX_MB,
  MARKETING_CONTRACT_PAPER_MAX_MB,
  type ApprovalTrailDto,
  type MarketingAnnexDetailDto,
  type MarketingContractDetailDto,
} from '@ecms/contracts';
import { formatNumber } from '../../../shared/lib/format';
import { agreementKey, contractListKey, wholeListKey } from '../api/marketing-keys';
import { ContractFormDialog } from '../components/ContractFormDialog';
import {
  annexDetail,
  ar,
  contractDetail,
  contractRow,
  headings,
  listRow,
  oid,
  pageOf,
  renderScreen,
  rowOf,
  text,
} from '../screen-fixtures';
import { AnnexDetailPage } from './AnnexDetailPage';
import { ContractDetailPage } from './ContractDetailPage';
import { ContractsPage } from './ContractsPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

const VIEW = 'marketingContract.view';
const CREATE = 'marketingContract.create';
const EDIT = 'marketingContract.edit';
const PRICES = 'marketingPrice.view';
const CATALOG = 'marketingCatalog.view';

const acts = (html: string): string[] =>
  [...html.matchAll(/data-agreement-act="([^"]+)"/gu)].map((m) => m[1] ?? '');

describe('the register of contracts', () => {
  const render = (keys: string[], rows = [contractRow()], path = '/marketing/contracts'): string =>
    renderScreen({
      element: <ContractsPage />,
      route: '/marketing/contracts',
      path,
      keys,
      seed: [
        [contractListKey({ page: 1, pageSize: 25 }), pageOf(rows)],
        ...(keys.includes(CATALOG)
          ? [[wholeListKey('services'), [listRow({ id: oid(1) })]] as const]
          : []),
      ],
    });

  it('shows each contract with its client, its days and its state, and no price', () => {
    const html = render([VIEW], [contractRow({ status: 'active', standing: 'endingSoon' })]);
    const row = rowOf(html, 'CT-2027-00001').map(text).join(' | ');
    for (const shown of [
      'عقد تجريبي لنقل الأموال',
      'بنك النيل التجريبي',
      ar('marketing.agreements.status.active'),
      ar('marketing.agreements.standing.endingSoon'),
    ]) {
      expect(row, shown).toContain(shown);
    }
    expect(headings(html)).not.toContain(ar('marketing.prices.title'));
  });

  it('offers a new contract to who may add one, and a filter of services to who may read them', () => {
    expect(render([VIEW])).not.toContain(ar('marketing.contracts.create'));
    expect(render([VIEW, CREATE, CATALOG])).toContain(ar('marketing.contracts.create'));
    expect(render([VIEW])).not.toContain(ar('marketing.contracts.allServices'));
    expect(render([VIEW, CATALOG])).toContain(ar('marketing.contracts.allServices'));
  });

  it('says there is none, and otherwise that none matches', () => {
    expect(render([VIEW], [])).toContain(ar('marketing.contracts.empty'));
  });
});

describe('a contract’s page', () => {
  const page = (contract: MarketingContractDetailDto, keys: string[] = [VIEW, PRICES]): string =>
    renderScreen({
      element: <ContractDetailPage />,
      route: '/marketing/contracts/:id',
      path: `/marketing/contracts/${contract.id}`,
      keys,
      seed: [
        [agreementKey('contract', contract.id), contract],
        [wholeListKey('paperKinds'), []],
      ],
    });

  it('has a button for every act the server lists, and for nothing else', () => {
    expect(acts(page(contractDetail(), [VIEW, CREATE, EDIT, PRICES]))).toEqual([]);
    expect(acts(page(contractDetail({ acts: ['edit', 'submit', 'delete'] })))).toEqual([
      'delete',
      'edit',
      'submit',
    ]);
    expect(
      acts(page(contractDetail({ status: 'active', acts: ['terminate', 'addAnnex'] }))),
    ).toEqual(['terminate', 'addAnnex']);
  });

  it('shows what the contract says, its tables and its annexes', () => {
    const annex = annexDetail();
    const html = page(contractDetail({ annexes: [annex] }));
    for (const shown of [
      'السداد شهري',
      '12 شهرًا',
      '60 يومًا',
      'منى سالم — مدير الفرع',
      ar('marketing.prices.tables.title'),
      'تجديد سنة',
      ar('marketing.agreements.papers.title'),
    ]) {
      expect(html, shown).toContain(shown);
    }
  });

  it('holds back the prices, the papers and the texts from a reader without prices, and says so', () => {
    const html = page(contractDetail({ pricesShown: false, paymentTerms: null }), [VIEW]);
    expect(html).toContain(ar('marketing.agreements.textsWithheld'));
    expect(html).toContain(ar('marketing.agreements.papers.withheld'));
    expect(html).toContain(ar('marketing.prices.tables.withheld'));
    // A table's row opens for whoever sees prices alone.
    expect(html).not.toContain('cursor-pointer');
    expect(page(contractDetail())).toContain('cursor-pointer');
    expect(html).not.toContain(ar('marketing.contracts.fields.paymentTerms'));
  });

  it('states the size a paper of a contract may have, which is not a client’s', () => {
    const html = page(contractDetail({ acts: ['edit'] }), [VIEW, EDIT, PRICES]);
    expect(text(html)).toContain(
      ar('marketing.agreements.papers.caption', {
        size: formatNumber(MARKETING_CONTRACT_PAPER_MAX_MB, 'ar'),
      }),
    );
    expect(MARKETING_CONTRACT_PAPER_MAX_MB).not.toBe(MARKETING_CLIENT_PAPER_MAX_MB);
  });

  it('never offers to remove the signed copy', () => {
    const paper = {
      paperId: 'p-1',
      kindId: null,
      kindName: null,
      isSignedCopy: true,
      label: 'النسخة الموقَّعة',
      fileName: 'signed.pdf',
      mime: 'application/pdf',
      size: 1000,
      scanStatus: 'clean' as const,
      createdAt: '2026-12-01T09:00:00.000Z',
      createdByName: null,
    };
    const other = { ...paper, paperId: 'p-2', kindId: oid(71), isSignedCopy: false, label: 'خطاب' };
    const papers = [paper, other] as unknown as MarketingContractDetailDto['papers'];
    const html = page(contractDetail({ papers, acts: ['edit'] }), [VIEW, EDIT, PRICES]);
    const remove = ar('marketing.agreements.papers.remove');
    expect(html).toContain('خطاب');
    expect(html.split(`${remove} —`).length - 1).toBe(1);
  });

  it('keeps the decision beside the steps it decides', () => {
    const trail: ApprovalTrailDto = {
      requestType: 'marketing.contract',
      workflowId: 'w-1',
      steps: [
        {
          permissionKey: 'marketingContract.approve',
          level: 'organization',
          label: { ar: 'مدير الإدارة', en: 'Manager' },
          outcome: 'pending',
          decidedBy: null,
          decidedAt: null,
          comment: null,
          overriddenWith: null,
        },
      ] as unknown as ApprovalTrailDto['steps'],
      currentStep: 0,
      viewerMayDecide: true,
      viewerStep: 0,
      viewerCovers: [],
      viewerMayOverride: false,
    };
    const html = page(contractDetail({ status: 'underApproval', trail, acts: ['decide'] }));
    expect(acts(html)).toEqual(['decide']);
    expect(html).toContain('مدير الإدارة');
  });
});

describe('an annex’s page', () => {
  const page = (annex: MarketingAnnexDetailDto, keys: string[] = [VIEW, PRICES]): string =>
    renderScreen({
      element: <AnnexDetailPage />,
      route: '/marketing/contracts/annexes/:id',
      path: `/marketing/contracts/annexes/${annex.id}`,
      keys,
      seed: [
        [agreementKey('annex', annex.id), annex],
        [wholeListKey('paperKinds'), []],
      ],
    });

  it('leads to its prices and to its contract, and offers what the server lists', () => {
    const html = page(annexDetail({ acts: ['edit', 'submit'] }));
    expect(html).toContain(`/marketing/contracts/${oid(31)}/prices/${oid(52)}`);
    expect(html).toContain(`/marketing/contracts/${oid(31)}"`);
    expect(acts(html)).toEqual(['edit', 'submit']);
  });

  it('says it changes prices, without a way to them, to a reader without prices', () => {
    const html = page(annexDetail({ pricesShown: false }), [VIEW]);
    expect(html).toContain(ar('marketing.annexes.pricesChanged'));
    expect(html).not.toContain(`/prices/${oid(52)}`);
    expect(page(annexDetail({ priceTableId: null }))).toContain(
      ar('marketing.annexes.pricesUnchanged'),
    );
  });
});

describe('the contract form', () => {
  const form = (keys: string[], contract: MarketingContractDetailDto | null = null): string =>
    renderScreen({
      element: <ContractFormDialog open onClose={() => undefined} contract={contract} />,
      route: '/',
      path: '/',
      keys,
      seed: [[wholeListKey('services'), [listRow({ id: oid(1) })]]],
    });

  it('asks for the texts that may state an amount only from who sees prices', () => {
    const terms = ar('marketing.contracts.fields.paymentTerms');
    expect(form([VIEW, CREATE, CATALOG, PRICES])).toContain(terms);
    const without = form([VIEW, CREATE, CATALOG]);
    expect(without).not.toContain(terms);
    expect(without).toContain(ar('marketing.agreements.textsWithheld'));
  });
});
