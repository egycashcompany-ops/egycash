// The org chart's page over a chart already read (P-ORG-3 §12): the switch between the two structures,
// and what its header offers when the structure on the page has nothing in it.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type MeDto, type OrgChartDepartmentDto, type OrgChartDto } from '@ecms/contracts';
import { authSlice } from '../../../../store/authSlice';
import { localeSlice } from '../../../../store/localeSlice';
import { ORG_CHART_KEY } from '../org-chart-queries';
import { OrgChartPage } from './OrgChartPage';

(globalThis as Record<string, unknown>).document ??= { body: {} };

const HQ = { id: 'hq', name: { ar: 'المهندسين', en: 'Mohandessin' } };
const TANTA = { id: 'tanta', name: { ar: 'طنطا', en: 'Tanta' } };
const department = (
  ar: string,
  branches: OrgChartDepartmentDto['branches'],
): OrgChartDepartmentDto => ({
  key: `catalog:${ar}`,
  departmentCatalogId: ar,
  editable: true,
  name: { ar, en: ar },
  branches,
  linkedBranchIds: branches.map((branch) => branch.id),
  sections: [],
});
const chart = (over: Partial<OrgChartDto> = {}): OrgChartDto => ({
  headOfficeBranchId: HQ.id,
  departments: [department('الحركة', [HQ, TANTA]), department('المالية', [HQ])],
  jobs: [],
  ...over,
});

const page = (data: OrgChartDto, url = '/organization/chart'): string => {
  const store = configureStore({
    reducer: { auth: authSlice.reducer, locale: localeSlice.reducer },
    preloadedState: {
      auth: {
        ...authSlice.getInitialState(),
        me: { permissions: { 'jobTitle.edit': 'organization' } } as unknown as MeDto,
      },
      locale: { locale: 'ar' as const, dir: 'rtl' as const },
    },
  });
  const client = new QueryClient();
  client.setQueryData(ORG_CHART_KEY, data);
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[url]}>
          <OrgChartPage />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

describe('the org chart’s page', () => {
  it('opens on the head office, and shows the branches’ departments alone behind the switch', () => {
    expect(page(chart())).toContain('المالية');
    const branches = page(chart(), '/organization/chart?structure=branches');
    expect(branches).toContain('الحركة');
    expect(branches).not.toContain('المالية');
    for (const button of ['المقر الرئيسي', 'الفروع', 'طباعة', 'تعديل الهيكل']) {
      expect(branches).toContain(button);
    }
  });

  it('keeps the switch and offers nothing to print or edit where the structure is empty', () => {
    const empty = page(chart({ departments: [department('الحركة', [TANTA])] }));
    expect(empty).toContain('الفروع');
    expect(empty).not.toContain('طباعة');
    expect(empty).not.toContain('تعديل الهيكل');
  });

  it('has no switch while the company has one structure', () => {
    const one = page(chart({ headOfficeBranchId: null }));
    expect(one).toContain('المالية');
    expect(one).toContain('طباعة');
    expect(one).not.toContain('المقر الرئيسي');
  });
});
