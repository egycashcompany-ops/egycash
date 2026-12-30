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
import { ApiError } from '../../../../shared/lib/api-client';
import { isRefusal } from '../org-chart-queries';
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
  vacantJobs: [],
  handledBy: null,
  ...over,
});
const vacant = (job: string): ReportingPreviewGroupDto['vacantJobs'][number] => ({
  placeId: job,
  jobTitleId: job,
  job: { ar: job, en: job },
  department: { ar: 'العمليات', en: 'Operations' },
  section: null,
  structure: null,
  shown: true,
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

  it('counts one and two people not named as Arabic does', () => {
    const more = (count: number): string =>
      text({ groups: [group({ managers: people(['سالم'], CAIRO, count) })] });
    expect(more(2)).toContain('سالم (رئيس قسم) وآخر');
    expect(more(3)).toContain('سالم (رئيس قسم) وآخران');
  });

  it('says which jobs are vacant, and who receives the requests then', () => {
    const said = text({
      groups: [
        group({
          gap: 'vacant',
          managers: people([]),
          vacantJobs: [vacant('رئيس قسم الدعم'), vacant('مدير الفرع')],
          handledBy: people(['نبيل']),
        }),
      ],
    });
    expect(said).toContain('القاهرة: شاغر: رئيس قسم الدعم — العمليات، مدير الفرع — العمليات');
    expect(said).toContain('تصل الطلبات إلى: نبيل (رئيس قسم)');
    expect(said).not.toContain('بدون مدير مباشر');
  });

  it('names the managers of the jobs that are held, and the one that is not', () => {
    const said = text({ groups: [group({ vacantJobs: [vacant('مدير الفرع')] })] });
    expect(said).toContain('سالم (رئيس قسم) شاغر: مدير الفرع — العمليات');
  });

  it('says there is no manager when no job is chosen', () => {
    const said = text({ groups: [group({ gap: 'noLine', managers: people([]) })] });
    expect(said).toContain('بدون مدير مباشر');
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

describe('what counts as a refused line', () => {
  it('is an answer about the line, never a server that could not answer', () => {
    for (const status of [400, 403, 404, 409, 422]) {
      expect(isRefusal(new ApiError('X', 'x', status)), String(status)).toBe(true);
    }
    for (const status of [408, 429, 500, 503]) {
      expect(isRefusal(new ApiError('X', 'x', status)), String(status)).toBe(false);
    }
    expect(isRefusal(new TypeError('network'))).toBe(false);
    expect(isRefusal(null)).toBe(false);
  });
});
