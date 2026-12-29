// «المدير المباشر» on a profile (P-ORG-4 §4.8), and the manager surviving a write that does not carry it.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient } from '@tanstack/react-query';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { type EmployeeDto, type EmployeeReportingDto } from '@ecms/contracts';
import { localeSlice } from '../../../../store/localeSlice';
import { detailKey } from '../../../../shared/lib/query-keys';
import { DirectManager } from './components/DirectManager';
import { putProfile } from './api/profile-cache';

const NOBODY = { count: 0, named: [] };
const box = {
  placeId: 'p',
  jobTitleId: 'j',
  job: { ar: 'رئيس قسم الدعم الفني', en: 'Support head' },
  department: { ar: 'تكنولوجيا المعلومات', en: 'IT' },
  section: null,
  structure: null,
  shown: true,
};
const named: EmployeeReportingDto = {
  source: 'chart',
  gap: null,
  superiorJobs: [box],
  managers: {
    count: 1,
    named: [
      {
        employeeId: 'm',
        code: 'M1',
        name: 'سالم',
        jobTitle: box.job,
        branch: { ar: 'القاهرة', en: 'Cairo' },
      },
    ],
  },
  handledBy: null,
};

const text = (reporting: EmployeeReportingDto): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: { locale: { locale: 'ar' as const, dir: 'rtl' as const } },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <DirectManager reporting={reporting} />
    </Provider>,
  )
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

describe('the direct manager', () => {
  it('is named with their job and branch', () => {
    expect(text(named)).toBe('سالم رئيس قسم الدعم الفني · القاهرة');
  });

  it('is «شاغر», with the jobs, when nobody holds a job above', () => {
    const vacant = { ...named, gap: 'vacant' as const, managers: NOBODY };
    expect(text(vacant)).toBe('شاغر رئيس قسم الدعم الفني');
    const branch = { ...box, placeId: 'q', job: { ar: 'مدير الفرع', en: 'Branch manager' } };
    expect(text({ ...vacant, superiorJobs: [box, branch, { ...box, placeId: 'r' }] })).toBe(
      'شاغر رئيس قسم الدعم الفني مدير الفرع',
    );
  });

  it('gives the reason when there is nobody to name', () => {
    const none = (gap: EmployeeReportingDto['gap']): string =>
      text({ source: 'none', gap, superiorJobs: [], managers: NOBODY, handledBy: null });
    expect(none('noLine')).toBe('— لم تُحدَّد تبعية هذه الوظيفة بعد');
    expect(none('notOnChart')).toContain('غير موضوعة في هذا المكان');
    expect(none('ambiguous')).toContain('أكثر من قسم');
    expect(none('top')).toBe('— أعلى الهيكل التنظيمي');
  });
});

describe('who receives the requests', () => {
  it('is said when it is not the manager, and says HR when nobody can', () => {
    const above = { ...named.managers, named: [{ ...named.managers.named[0]!, name: 'هدى' }] };
    expect(text({ ...named, handledBy: above })).toBe(
      'سالم رئيس قسم الدعم الفني · القاهرة يستقبل طلباته: هدى',
    );
    const two = { count: 3, named: [above.named[0]!, { ...above.named[0]!, name: 'منى' }] };
    expect(text({ ...named, handledBy: two })).toContain('يستقبل طلباته: هدى أو منى وآخر');
    expect(text({ ...named, gap: 'vacant', managers: NOBODY, handledBy: NOBODY })).toBe(
      'شاغر رئيس قسم الدعم الفني تستقبل الموارد البشرية طلباته',
    );
  });
});

describe('a write’s answer in the profile', () => {
  const key = detailKey('hr', 'employees', 'e1');
  const answer = { id: 'e1', code: 'E1', reporting: null } as unknown as EmployeeDto;

  it('keeps the manager already on the page', () => {
    const qc = new QueryClient();
    qc.setQueryData(key, { ...answer, code: 'OLD', reporting: named });
    putProfile(qc, answer);
    expect(qc.getQueryData(key)).toEqual({ ...answer, reporting: named });
  });

  it('is stored as stale when nobody has opened the profile, so opening it reads the manager', () => {
    const qc = new QueryClient();
    putProfile(qc, answer);
    expect(qc.getQueryData(key)).toEqual(answer);
    expect(qc.getQueryState(key)?.dataUpdatedAt).toBe(0);
  });
});
