// «غير مُسنَد إلى فرع» — the mark that says nobody has picked this candidate up yet.
//
// The read fix made a candidate with no branch visible to EVERY branch-scoped recruiter at once.
// That is what the owner asked for, and it has a cost the mark pays for: without it the same person
// sits on four dashboards looking exactly like each recruiter's own work, and nobody can tell which
// rows are waiting to be claimed. So this file holds down what a later edit could quietly undo:
//
//   1. The mark appears when, and only when, the candidate has no branch.
//   2. It says «via link» for someone who came through the public Apply page, and the plain mark
//      otherwise — the two are different situations and the row should not claim the wrong one.
//   3. It reads correctly in Arabic as well as English, because the dashboard is used in Arabic.
//   4. The dashboard offers the matching filter, and carries it in the URL so the queue can be
//      bookmarked and shared.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { type Locale } from '@ecms/contracts';
import { localeSlice } from '../../../../store/localeSlice';
import { translate } from '../../../../platform/localization/i18n';
import { UnassignedBadge } from './components/UnassignedBadge';

const HERE = dirname(fileURLToPath(import.meta.url));
const LIST_PAGE = readFileSync(join(HERE, 'pages/ApplicantsListPage.tsx'), 'utf8');
const FILTERS = readFileSync(join(HERE, 'components/ApplicantFilters.tsx'), 'utf8');

const store = (locale: Locale) =>
  configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: {
      locale: { locale, dir: (locale === 'ar' ? 'rtl' : 'ltr') as 'rtl' | 'ltr' },
    },
  });

const render = (branchId: string | null, intakeChannel: string, locale: Locale = 'en'): string =>
  renderToStaticMarkup(
    <Provider store={store(locale)}>
      <UnassignedBadge branchId={branchId} intakeChannel={intakeChannel} />
    </Provider>,
  );

describe('the mark on a candidate no branch has picked up', () => {
  it('is absent for a candidate somebody already owns', () => {
    expect(render('branch-1', 'web')).toBe('');
    expect(render('branch-1', 'internal')).toBe('');
  });

  it('names the public Apply page for a candidate who came through the link', () => {
    const html = render(null, 'web');
    expect(html).toContain(translate('en', 'applicants.unassigned.viaLink'));
    expect(html).not.toContain(translate('en', 'applicants.unassigned.mark') + '<');
    expect(html).toContain('applicant-unassigned');
  });

  it('says the plain mark for an unplaced candidate who arrived another way', () => {
    const html = render(null, 'internal');
    expect(html).toContain(translate('en', 'applicants.unassigned.mark'));
    expect(html).not.toContain(translate('en', 'applicants.unassigned.viaLink'));
  });

  it('carries the hint that says what to do about it, not only that something is missing', () => {
    const hint = translate('en', 'applicants.unassigned.hint');
    expect(render(null, 'web')).toContain(hint);
    // The hint names the action — assigning a branch during screening — rather than restating the
    // mark. A label that only repeats itself tells a recruiter nothing they cannot already see.
    expect(hint.toLowerCase()).toContain('screening');
  });

  it('reads in Arabic, which is how the dashboard is actually used', () => {
    const html = render(null, 'web', 'ar');
    expect(html).toContain(translate('ar', 'applicants.unassigned.viaLink'));
    expect(html).toContain(translate('ar', 'applicants.unassigned.hint'));
    // Really Arabic, not an English string sitting in the Arabic table.
    expect(translate('ar', 'applicants.unassigned.viaLink')).toMatch(/[؀-ۿ]/);
    expect(translate('ar', 'applicants.unassigned.mark')).toMatch(/[؀-ۿ]/);
    expect(translate('ar', 'applicants.unassigned.hint')).toMatch(/[؀-ۿ]/);
  });

  it('is both languages for every one of the four labels', () => {
    for (const key of [
      'applicants.unassigned.mark',
      'applicants.unassigned.viaLink',
      'applicants.unassigned.hint',
      'applicants.filters.unassignedOnly',
    ] as const) {
      expect(translate('en', key), key).toBeTruthy();
      expect(translate('ar', key), key).toBeTruthy();
      expect(translate('ar', key), key).not.toBe(translate('en', key));
    }
  });
});

describe('the queue it belongs to', () => {
  it('is offered on the dashboard as a filter of its own', () => {
    expect(FILTERS).toContain('applicants.filters.unassignedOnly');
    expect(FILTERS).toContain('unassignedOnly');
  });

  it('counts as an active filter, so the «clear» control knows it is on', () => {
    // Left out of that expression, the checkbox would stay checked with no way to see why the list
    // is short — the same invisible-state bug in the other direction.
    expect(FILTERS).toMatch(/f\.unassignedOnly/);
  });

  it('is carried in the URL, so the queue can be bookmarked and sent to someone', () => {
    expect(LIST_PAGE).toContain("sp.get('unassigned') === '1'");
    expect(LIST_PAGE).toMatch(/unassigned: nf\.unassignedOnly \? '1' : null/);
    expect(LIST_PAGE).toMatch(/unassigned: true/);
  });

  it('shows the mark through the component, so what this file proves is what the page renders', () => {
    // Were the page to inline its own copy of the pill again, every assertion above would still
    // pass while the dashboard showed something else.
    expect(LIST_PAGE).toContain('<UnassignedBadge');
    expect(LIST_PAGE).not.toContain("t('applicants.unassigned.");
  });
});
