// What the line dialog says about the managers before anything is saved (P-ORG-4 §4.8).
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import {
  type ReportingPeopleDto,
  type ReportingPreviewDto,
  type ReportingPreviewGroupDto,
} from '@ecms/contracts';
import { localeSlice } from '../../../../store/localeSlice';
import { ReportingPreview } from './ReportingLineDialog';

const CAIRO = { ar: 'القاهرة', en: 'Cairo' };
const TANTA = { ar: 'طنطا', en: 'Tanta' };

const people = (
  names: readonly string[],
  branch = CAIRO,
  count = names.length,
): ReportingPeopleDto => ({
  count,
  named: names.map((name) => ({
    employeeId: name,
    code: name,
    name,
    jobTitle: { ar: 'رئيس قسم', en: 'Head' },
    branch,
  })),
});
const group = (over: Partial<ReportingPreviewGroupDto>): ReportingPreviewGroupDto => ({
  branchId: 'b1',
  branch: CAIRO,
  employeeCount: 3,
  gap: null,
  managers: people(['سالم']),
  handledBy: null,
  ...over,
});
const text = (preview: Partial<ReportingPreviewDto>): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: { locale: { locale: 'ar' as const, dir: 'rtl' as const } },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <ReportingPreview
        preview={{ employeeCount: 3, personalCount: 0, groups: [], ...preview }}
        locale="ar"
      />
    </Provider>,
  )
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

describe('the preview of a reporting line', () => {
  it('names the manager, and their branch only when it is another one', () => {
    expect(text({ groups: [group({})] })).toContain('القاهرة: سالم (رئيس قسم)');
    expect(text({ groups: [group({ branch: TANTA })] })).toContain(
      'طنطا: سالم (رئيس قسم · القاهرة)',
    );
  });

  it('says any one of several decides, and how many are not named', () => {
    const said = text({ groups: [group({ managers: people(['سالم', 'هاني'], CAIRO, 7) })] });
    expect(said).toMatch(/سالم \(رئيس قسم\) أو هاني \(رئيس قسم\) و(5|٥) آخرون \(يكفي قرار أحدهم\)/);
  });

  it('says the job is vacant, and who receives the requests then', () => {
    const said = text({
      groups: [group({ gap: 'vacant', managers: people([]), handledBy: people(['نبيل']) })],
    });
    expect(said).toContain('المسمى شاغر');
    expect(said).toContain('تصل الطلبات إلى: نبيل (رئيس قسم)');
  });

  it('says HR when nobody above can act', () => {
    const said = text({ groups: [group({ handledBy: people([]) })] });
    expect(said).toContain('سالم');
    expect(said).toContain('تصل الطلبات إلى الموارد البشرية');
  });

  it('says so when nobody holds the job', () => {
    expect(text({ employeeCount: 0 })).toBe('لا يوجد موظفون في هذه الوظيفة هنا الآن.');
  });
});
