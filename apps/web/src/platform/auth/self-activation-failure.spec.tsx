// «تفعيل الحساب»: each way it can fail has a sentence of its own, in both languages, and the page
// says what a code looks like. No DOM in this suite, so the page is read as its first markup and as
// source, like the sign-in page beside it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { ErrorCodes, typedEmployeeCode, EMPLOYEE_CODE_PATTERN, type Locale } from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { translate } from '../localization/i18n';
import { SelfActivationPage } from './SelfActivationPage';
import { selfActivationFailure } from './self-activation-failure';

const LOCALES: Locale[] = ['en', 'ar'];
const PREFIX = 'platform.auth.selfActivation.';
const answered = (code: string, status = 422): unknown => ({ code, message: code, status });

describe('why an activation did not go through', () => {
  it.each([
    [ErrorCodes.AUTH_SELF_ACTIVATION_REFUSED, 422, `${PREFIX}refused`],
    [ErrorCodes.AUTH_SELF_ACTIVATION_PHONE_MISMATCH, 422, `${PREFIX}phoneMismatch`],
    [ErrorCodes.AUTH_SELF_ACTIVATION_ALREADY_ACTIVE, 422, `${PREFIX}alreadyActive`],
    [ErrorCodes.RATE_LIMITED, 429, `${PREFIX}tooMany`],
    [ErrorCodes.VALIDATION_FAILED, 400, `${PREFIX}refused`],
    [ErrorCodes.INTERNAL, 500, 'platform.auth.login.serverError'],
    ['SOMETHING_NEW', 404, `${PREFIX}unexpected`],
  ])('%s', (code, status, key) => {
    expect(selfActivationFailure(answered(code, status), true).key).toBe(key);
    for (const locale of LOCALES) expect(translate(locale, key)).not.toBe(key);
  });

  it('no connection and no server are not «these details do not match»', () => {
    expect(selfActivationFailure(new TypeError('x'), false).key).toBe(
      'platform.auth.login.offline',
    );
    expect(selfActivationFailure(new TypeError('x'), true).key).toBe(
      'platform.auth.login.unreachable',
    );
  });

  it('an unknown answer keeps its reference number, and speaks of activating', () => {
    const answer = { ...(answered('SOMETHING_NEW', 404) as object), requestId: 'req_1' };
    expect(selfActivationFailure(answer, true)).toEqual({
      key: `${PREFIX}unexpectedWithRef`,
      params: { requestId: 'req_1' },
    });
    for (const locale of LOCALES) {
      const text = translate(locale, `${PREFIX}unexpectedWithRef`, { requestId: 'req_1' });
      expect(text).toContain('req_1');
      expect(text).not.toMatch(/تسجيل الدخول|[Ss]ign-in/);
    }
  });

  it('sends nobody to a «forgot password» page: there is none', () => {
    for (const locale of LOCALES) {
      for (const key of ['refused', 'alreadyActive', 'phoneMismatch', 'tooMany']) {
        expect(translate(locale, PREFIX + key)).not.toMatch(/«(نسيت كلمة المرور|Forgot password)»/);
      }
    }
  });
});

describe('what a code looks like', () => {
  it.each(LOCALES)(
    '%s: both pages show an example the company’s codes are shaped like',
    (locale) => {
      for (const key of [`${PREFIX}employeeCodeHint`, 'platform.auth.login.identifierHint']) {
        const example = /\d[\d-]+/.exec(translate(locale, key))?.[0] ?? '';
        expect(example, key).toMatch(EMPLOYEE_CODE_PATTERN);
        expect(typedEmployeeCode(example)).toEqual({ code: example });
      }
    },
  );

  it('the page draws it under the box', () => {
    const store = configureStore({
      reducer: { locale: localeSlice.reducer },
      preloadedState: { locale: { locale: 'ar' as const, dir: 'rtl' as const } },
    });
    const markup = renderToStaticMarkup(
      <Provider store={store}>
        <MemoryRouter>
          <SelfActivationPage />
        </MemoryRouter>
      </Provider>,
    );
    expect(markup).toContain(translate('ar', `${PREFIX}employeeCodeHint`));
    expect(markup).toContain(translate('ar', `${PREFIX}nationalIdHint`));
    // The three boxes turn Arabic digits into the ones the registry holds, as they are typed.
    expect(markup.match(/data-input-rule="(digits|phone)"/g)).toHaveLength(3);
    // Nothing is red before the button is pressed.
    expect(markup).not.toContain('data-field-missing');
  });
});

describe('a button pressed with a box empty sends nothing', () => {
  const read = (page: string): string =>
    readFileSync(new URL(`./${page}`, import.meta.url), 'utf8');

  it.each(['SelfActivationPage.tsx', 'LoginPage.tsx'])('%s', (page) => {
    expect(read(page)).toMatch(/<Form onSubmit=\{required\.guard\(submit(Credentials)?\)\}/);
  });

  it('nor does one a digit short, which would use up an attempt', () => {
    const source = read('SelfActivationPage.tsx');
    expect(source).toContain('ok: digitsIn(nationalId) === NATIONAL_ID_DIGITS');
    expect(source).toContain('ok: digitsIn(phone) >= SHORTEST_MOBILE');
    for (const locale of LOCALES) {
      for (const key of ['phoneLength', 'nationalIdLength']) {
        expect(translate(locale, PREFIX + key, { count: 13 })).toContain('13');
      }
    }
  });
});
