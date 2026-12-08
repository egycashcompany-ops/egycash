// «إرجاع إلى مرحلة سابقة» — who sees the button, and where it is allowed to stand.
//
// Both halves are the feature. The act itself was never broken; it was switched off because the
// button sat in the candidate page's action row, one button away from «تعديل», and people
// correcting a typo pressed it. So this file holds down two things a later edit could undo without
// noticing:
//
//   1. WHO. `applicantReturn.execute` is break-glass and granted to no role, so for almost every
//      reader the component must render NOTHING — not a disabled button, which still invites the
//      press and still has to be explained.
//   2. WHERE. The candidate page must mount it on the stage bar (`aside`) and not in the action
//      row (`actions`) beside «تعديل». That is the entire reason the feature was off.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { type ApplicantDto, type Locale, type MeDto } from '@ecms/contracts';
import { localeSlice } from '../../../../store/localeSlice';
import { authSlice } from '../../../../store/authSlice';
import { uiSlice } from '../../../../store/uiSlice';
import { translate } from '../../../../platform/localization/i18n';
import { ReturnToStageAction } from './components/ReturnToStageAction';

const HERE = dirname(fileURLToPath(import.meta.url));
const DETAIL_PAGE = readFileSync(join(HERE, 'pages/ApplicantDetailPage.tsx'), 'utf8');

const KEY = 'applicantReturn.execute';
/** Everything else HR does to a candidate — the reader who must NOT be offered this. */
const WITHOUT = ['applicant.view', 'applicant.edit', 'applicant.reassign', 'interview.decide'];

const applicant = (): ApplicantDto =>
  ({ id: 'app-1', code: 'APP-2026-000001', fullNameAr: 'مرشَّح', version: 0 }) as unknown as ApplicantDto;

const store = (grants: string[], locale: Locale) =>
  configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer, ui: uiSlice.reducer },
    preloadedState: {
      locale: { locale, dir: (locale === 'ar' ? 'rtl' : 'ltr') as 'rtl' | 'ltr' },
      auth: {
        me: {
          id: 'u1',
          permissions: Object.fromEntries(grants.map((p) => [p, 'organization'])),
        } as unknown as MeDto,
        status: 'signedIn' as const,
      },
      ui: { theme: 'light' as const, sidebarOpen: false },
    },
  });

const render = (grants: string[], locale: Locale = 'en'): string =>
  renderToStaticMarkup(
    <Provider store={store(grants, locale)}>
      <MemoryRouter>
        <ReturnToStageAction applicant={applicant()} />
      </MemoryRouter>
    </Provider>,
  );

describe('who is offered the return', () => {
  it('renders NOTHING for a recruiter who holds every other applicant authority', () => {
    expect(render(WITHOUT)).toBe('');
  });

  it('renders nothing at all — not a disabled button someone still has to ask about', () => {
    const markup = render(WITHOUT);
    expect(markup).not.toMatch(/<button/i);
    expect(markup).not.toMatch(/disabled/i);
  });

  it('offers it to a holder of the break-glass key, in both languages', () => {
    const en = render([...WITHOUT, KEY], 'en');
    expect(en).toMatch(/<button/i);
    expect(en).toContain(translate('en', 'applicants.returnToStage.title'));

    const ar = render([...WITHOUT, KEY], 'ar');
    expect(ar).toContain(translate('ar', 'applicants.returnToStage.title'));
  });

  it('does not open the dialog until it is pressed — the page costs nothing to load', () => {
    // The target picker and the server preview belong to the dialog; a closed action renders
    // neither, so merely opening a candidate asks the API for nothing extra.
    // «Will be superseded» belongs to the preview panel and appears nowhere else, so its absence
    // is proof the dialog is closed (the picker's own label is a prefix of the button's).
    expect(render([...WITHOUT, KEY])).not.toContain(translate('en', 'applicants.returnToStage.supersedes'));
  });
});

describe('where the button stands on the candidate page', () => {
  it('is mounted on the stage bar, not in the action row beside «تعديل»', () => {
    const mount = DETAIL_PAGE.indexOf('<ReturnToStageAction');
    const aside = DETAIL_PAGE.indexOf('aside={');
    const actions = DETAIL_PAGE.indexOf('actions={');
    expect(mount).toBeGreaterThan(-1);
    expect(aside).toBeGreaterThan(-1);
    expect(actions).toBeGreaterThan(-1);
    // `aside` is declared before `actions`, so being between the two puts it in the stage bar.
    // This is the assertion that fails if anyone moves it back next to the edit button.
    expect(mount).toBeGreaterThan(aside);
    expect(mount).toBeLessThan(actions);
  });

  it('is gated at the component, so the page never has to remember to wrap it', () => {
    const source = readFileSync(join(HERE, 'components/ReturnToStageAction.tsx'), 'utf8');
    expect(source).toContain(KEY);
  });
});
