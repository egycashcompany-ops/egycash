// The customer portal's screens, held to the old `pages/portal/PortalApp.jsx`:
//
//   · «الإقفال الشهرى» shows the same EIGHT columns the printed sheet prints — «المعدل بالجرام» and
//     «عدد السبائك» had been dropped from the screen only (:112);
//   · each report leads its own filter row with «نوع السبائك», offering all five metals (:19, :77,
//     :102), and its print button reads «طباعة»;
//   · a print the browser blocked tells the customer so (print.js:127, :273) instead of doing
//     nothing;
//   · the overview's ten tiles carry their glyph and, under each weight, the kilos (:52, :169-184);
//   · the tables' old headings and words: «المندوب» on receipts and keys, «التاريخ» on keys,
//     «الاسم» on delegates, «المعدن» and «رقم التحويل», the portal's own status words (:20), plain
//     two-decimal weights, and the old empty lines.
//
// What the port ADDED and the owner kept is pinned as still there: the serial search, «العيار»,
// the transfers' direction / other-party columns, the receipts' weight and the keys' return date.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import {
  type GoldFundClosingDto,
  type GoldFundMovementDto,
  type GoldPortalBarDto,
  type GoldPortalKeyDto,
  type GoldPortalOverviewDto,
  type GoldPortalReceiptDto,
  type GoldPortalRepresentativeDto,
  type GoldPortalTransferDto,
  type Paginated,
} from '@ecms/contracts';
import { localeSlice } from '../../../store/localeSlice';
import { authSlice } from '../../../store/authSlice';
import { uiSlice } from '../../../store/uiSlice';
import { translate } from '../../../platform/localization/i18n';
import { toast } from '../../../shared/ui/toast/toast-store';
import { PortalOverviewPage } from './pages/PortalOverviewPage';
import { PortalBarsPage } from './pages/PortalBarsPage';
import { PortalDrawersPage } from './pages/PortalDrawersPage';
import { PortalReceivingPage } from './pages/PortalReceiptsPage';
import { PortalTransfersPage } from './pages/PortalTransfersPage';
import { PortalKeysPage } from './pages/PortalKeysPage';
import { PortalRepresentativesPage } from './pages/PortalRepresentativesPage';
import { announceIfBlocked, PortalReportsPage } from './pages/PortalReportsPage';

const page = <T,>(items: T[]): Paginated<T> => ({
  items,
  meta: { page: 1, pageSize: 15, totalItems: items.length, totalPages: 1 },
});

const OVERVIEW: GoldPortalOverviewDto = {
  totalBars: 1200,
  totalWeight: 12500,
  goldWeight: 10000,
  silverWeight: 2500,
  totalDrawers: 4,
  receivingCount: 7,
  deliveryCount: 3,
  transferCount: 2,
  keysCount: 5,
  representativesCount: 6,
  byMetal: {},
};

const BAR: GoldPortalBarDto = {
  id: 'b1',
  serialNumber: 'SN-0001',
  brand: null,
  metalType: 'gold',
  purity: '999.9',
  weight: 12.5,
  status: 'in_vault',
  vaultName: 'الخزينة الرئيسية',
  drawerLabel: 'A-1',
};

const RECEIPT: GoldPortalReceiptDto = {
  id: 'r1',
  receiptNumber: 'RC-1',
  receiptDate: '2026-03-01T00:00:00.000Z',
  representativeName: 'أحمد علي',
  barsCount: 3,
  totalWeight: 1234.5,
  status: 'confirmed',
};

const TRANSFER: GoldPortalTransferDto = {
  id: 't1',
  transferNumber: 'TR-1',
  transferDate: '2026-03-01T00:00:00.000Z',
  direction: 'in',
  counterpartyName: 'شركة أخرى',
  barsCount: 2,
  totalWeight: 1000,
  status: 'confirmed',
};

const KEY: GoldPortalKeyDto = {
  id: 'k1',
  vaultName: 'الخزينة الرئيسية',
  drawerNumber: 1,
  drawerLabel: 'A-1',
  representativeName: 'أحمد علي',
  status: 'active',
  handoverDate: '2026-03-01T00:00:00.000Z',
  returnDate: null,
};

const REP: GoldPortalRepresentativeDto = {
  id: 'p1',
  fullName: 'أحمد علي',
  nationalId: '29001010100001',
  phone: '0100',
  jobTitle: 'محاسب',
  status: 'active',
};

const CLOSING: GoldFundClosingDto = {
  metalType: 'gold',
  funds: [
    {
      companyId: 'f1',
      name: 'صندوق الذهب',
      rows: [
        {
          year: 2026,
          month: 3,
          inCount: 4,
          outCount: 1,
          inWeight: 400,
          outWeight: 100,
          netWeight: 300,
          balanceCount: 17,
          balanceWeight: 1700,
        },
      ],
    },
  ],
};

const MOVEMENT_EMPTY = {
  rows: [],
  totals: {},
  metalType: 'gold',
  year: 2026,
  fromMonth: 1,
  toMonth: 3,
} as unknown as GoldFundMovementDto;

// Mutable per test: the closing figures, so the empty case can be drawn too.
const state: { closing: GoldFundClosingDto; reps: GoldPortalRepresentativeDto[] } = {
  closing: CLOSING,
  reps: [REP],
};

vi.mock('./api/portal-queries', () => {
  const settled = <T,>(data: T) => ({
    data,
    isLoading: false,
    isError: false,
    error: null,
    refetch: () => Promise.resolve(),
  });
  return {
    useGoldPortalMe: () => settled({ companyType: 'fund' }),
    useGoldPortalOverview: () => settled(OVERVIEW),
    useGoldPortalBars: () => settled(page([BAR])),
    useGoldPortalDrawers: () => settled([]),
    useGoldPortalReceiving: () => settled(page([RECEIPT])),
    useGoldPortalDelivery: () => settled(page([])),
    useGoldPortalTransfers: () => settled(page([TRANSFER])),
    useGoldPortalKeys: () => settled(page([KEY])),
    useGoldPortalRepresentatives: () => settled(page(state.reps)),
    useGoldPortalMovement: () => settled(MOVEMENT_EMPTY),
    useGoldPortalClosing: () => settled(state.closing),
  };
});

afterEach(() => {
  state.closing = CLOSING;
  state.reps = [REP];
  vi.resetAllMocks().restoreAllMocks();
});

const render = (element: JSX.Element, url = '/portal'): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: { locale: { locale: 'ar' as const, dir: 'rtl' as const } },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <MemoryRouter initialEntries={[url]}>{element}</MemoryRouter>
    </Provider>,
  );
};

const text = (html: string): string => html.replace(/<[^>]*>/gu, ' ').replace(/\s+/gu, ' ');
/** The table's header cells, in order. */
const headers = (html: string): string[] =>
  [...html.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gu)].map((m) => text(m[1] ?? '').trim());
/** The opening tag of the button that reads «طباعة», or undefined when there is none. */
const printButton = (html: string): string | undefined =>
  [...html.matchAll(/(<button[^>]*>)([\s\S]*?)<\/button>/gu)].find((m) =>
    text(m[2] ?? '').includes('طباعة'),
  )?.[1];

describe('portal reports — الإقفال الشهرى', () => {
  it('shows the eight columns the printed sheet prints, «المعدل بالجرام» and «عدد السبائك» included', () => {
    const html = render(<PortalReportsPage />, '/portal/reports?tab=closing');
    expect(headers(html)).toEqual([
      'الشهر - السنة',
      'دخول سبائك',
      'خروج سبائك',
      'دخول وزن',
      'خروج وزن',
      'المعدل بالجرام',
      'عدد السبائك',
      'رصيد الاغلاق',
    ]);
    const body = text(html);
    expect(body).toContain('2026-03');
    expect(body).toContain('300.00'); // the net weight
    expect(body).toContain(' 17 '); // the closing bar count
    expect(body).toContain('1,700.00');
    // The fund's name on its banner above the table.
    expect(body).toContain('صندوق الذهب');
  });

  it('leads its filter row with «نوع السبائك» offering all five metals, and prints «طباعة»', () => {
    const html = render(<PortalReportsPage />, '/portal/reports?tab=closing');
    const options = [...html.matchAll(/<option[^>]*>([^<]*)<\/option>/gu)].map((m) => m[1]);
    expect(options).toEqual(['ذهب', 'فضة', 'بلاتين', 'بلاديوم', 'أخرى']);
    expect(text(html)).toContain('نوع السبائك');
    expect(text(html)).toContain('طباعة');
    expect(text(html)).not.toContain('طباعة / عرض');
  });

  it('says «لا توجد بيانات» when there is no fund to close', () => {
    state.closing = { metalType: 'gold', funds: [] };
    const html = render(<PortalReportsPage />, '/portal/reports?tab=closing');
    expect(text(html)).toContain('لا توجد بيانات');
  });

  it('keeps «طباعة» clickable with no fund, so an empty closing sheet can still be printed', () => {
    state.closing = { metalType: 'gold', funds: [] };
    const html = render(<PortalReportsPage />, '/portal/reports?tab=closing');
    expect(printButton(html)).toBeDefined();
    expect(printButton(html)).not.toMatch(/\sdisabled(?=[\s=>])/u);
  });
});

describe('portal reports — معدل الحركة الشهرى', () => {
  it('puts the metal first in its own filter row and says «لا توجد حركة» when nothing moved', () => {
    const html = render(<PortalReportsPage />, '/portal/reports');
    const body = text(html);
    expect(body.indexOf('نوع السبائك')).toBeLessThan(body.indexOf('السنة'));
    expect(body).toContain('لا توجد حركة');
    expect(headers(html)).toContain('المعدل بالجرام');
    expect(headers(html)).toContain('عدد السبائك');
  });

  it('keeps «طباعة» clickable when nothing moved, so an empty-period statement can be printed', () => {
    const html = render(<PortalReportsPage />, '/portal/reports');
    expect(text(html)).toContain('لا توجد حركة');
    expect(printButton(html)).toBeDefined();
    expect(printButton(html)).not.toMatch(/\sdisabled(?=[\s=>])/u);
  });
});

describe('a blocked print window', () => {
  const ar = (key: string): string => translate('ar', key);

  it('tells the customer to allow pop-ups, in the old words', () => {
    const error = vi.spyOn(toast, 'error').mockImplementation(() => '');
    announceIfBlocked(false, ar);
    expect(error).toHaveBeenCalledWith('فضلاً اسمح بالنوافذ المنبثقة للطباعة');
  });

  it('says nothing when the window opened', () => {
    const error = vi.spyOn(toast, 'error').mockImplementation(() => '');
    announceIfBlocked(true, ar);
    expect(error).not.toHaveBeenCalled();
  });
});

describe('portal overview', () => {
  it('draws ten tiles with their glyphs, the old labels, and the kilos under each weight', () => {
    const html = render(<PortalOverviewPage />);
    expect(html.match(/<svg/gu)).toHaveLength(10);
    const body = text(html);
    for (const label of [
      'إجمالي السبائك',
      'الأدراج',
      'المفاتيح',
      'المناديب',
      'الوزن الكلي',
      'وزن الذهب',
      'وزن الفضة',
      'عمليات الدخول',
      'عمليات الخروج',
      'عمليات التحويل',
    ]) {
      expect(body).toContain(label);
    }
    expect(body).not.toContain('المفاتيح المستلمة');
    expect(body).toContain('12,500 جم');
    expect(body).toContain('12.50 كجم');
    expect(body).toContain('10.00 كجم');
    expect(body).toContain('2.50 كجم');
  });
});

describe('portal tables — the old headings and words', () => {
  it('bars: «المعدن», a plain two-decimal weight and «بالخزينة»; the serial search and «العيار» stay', () => {
    const html = render(<PortalBarsPage />, '/portal/bars');
    expect(headers(html)).toEqual([
      'الرقم التسلسلي',
      'المعدن',
      'العيار',
      'الوزن',
      'الخزينة',
      'الدرج',
      'الحالة',
    ]);
    const body = text(html);
    expect(body).toContain('12.50');
    expect(body).not.toContain('12.5 جم');
    expect(body).toContain('بالخزينة');
    expect(html).toContain(translate('ar', 'gold.portal.bars.searchPlaceholder'));
  });

  it('receipts: the delegate is «المندوب», a confirmed receipt reads «مؤكد»', () => {
    const html = render(<PortalReceivingPage />, '/portal/receiving');
    expect(headers(html)).toEqual([
      'رقم الإيصال',
      'التاريخ',
      'المندوب',
      'عدد السبائك',
      'الوزن',
      'الحالة',
    ]);
    const body = text(html);
    expect(body).not.toContain('حامل المفتاح');
    expect(body).toContain('مؤكد');
    expect(body).toContain('1,234.50');
  });

  it('transfers: «رقم التحويل» and «مؤكد»; the direction and other-party columns stay', () => {
    const html = render(<PortalTransfersPage />, '/portal/transfers');
    expect(headers(html)).toEqual([
      'رقم التحويل',
      'التاريخ',
      'الاتجاه',
      'الطرف الآخر',
      'عدد السبائك',
      'الوزن',
      'الحالة',
    ]);
    expect(text(html)).toContain('مؤكد');
    expect(text(html)).toContain('1,000.00');
  });

  it('keys: «المندوب», «التاريخ» and an active key reading «نشط»', () => {
    const html = render(<PortalKeysPage />, '/portal/keys');
    expect(headers(html)).toEqual([
      'الخزينة',
      'الدرج',
      'المندوب',
      'الحالة',
      'التاريخ',
      'تاريخ الاسترجاع',
    ]);
    expect(text(html)).toContain('نشط');
    expect(text(html)).not.toContain('مُسلّم');
  });

  it('delegates: headed «الاسم», and «لا يوجد مناديب» when there are none', () => {
    const html = render(<PortalRepresentativesPage />, '/portal/representatives');
    expect(headers(html)[0]).toBe('الاسم');
    state.reps = [];
    expect(text(render(<PortalRepresentativesPage />, '/portal/representatives'))).toContain(
      'لا يوجد مناديب',
    );
  });

  it('drawers: the old empty line «لا توجد أدراج»', () => {
    expect(text(render(<PortalDrawersPage />, '/portal/drawers'))).toContain('لا توجد أدراج');
  });
});
