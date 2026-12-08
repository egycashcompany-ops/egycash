// «بيانات الشركة في أوراق التعيين» (A29) — a markup spec of the card on «قوالب العقود», the save
// hook over a real QueryClient, and the rules around them:
//   · three groups — the contract's first party, form 1's establishment, the bank letter — each fact
//     with its hint; the figures' boxes left to right, numeric;
//   · never saved: the notice that the forms print blank and no contract is issued yet;
//   · without the grant company-wide: read-only, and says why;
//   · a paper whose text HR edited is named, because it does not print these facts — and one still
//     at its previous revision (the one-off copy was held) is named apart;
//   · the figures' boxes take the shared numbers-only rule; every box is tied to its label, and a
//     wrong value turns the box itself red;
//   · the contract's first party is marked required, and said incomplete whenever it is;
//   · a first read that failed says so, with a retry;
//   · Arabic-Indic typing is folded to Latin, the version read is what the save sends, and a stale
//     save reads the latest copy again and says so — in place, never as a global toast;
//   · every word is in the catalogue, in both languages, and every figure is Latin.
//
// Every value below is invented.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import {
  HIRING_PAPER_SETTING_FIELDS,
  type HiringPaperSettingsDto,
  type Locale,
  type SaveHiringPaperSettingsInput,
} from '@ecms/contracts';
import { translate } from '../../../platform/localization/i18n';
import { applyInputChange } from '../../../shared/lib/input-rules';
import { keysForTopic } from '../../../platform/realtime/invalidation-registry';
import { ApiError } from '../../../shared/lib/api-client';
import { localeSlice } from '../../../store/localeSlice';
import type * as ToastStore from '../../../shared/ui/toast/toast-store';

const saved = vi.hoisted(() => [] as unknown[]);
const refuse = vi.hoisted(() => ({ with: null as unknown }));
const raised = vi.hoisted(() => [] as string[]);
vi.mock('../../../shared/ui/toast/toast-store', async (importOriginal) => {
  const actual = await importOriginal<typeof ToastStore>();
  return {
    ...actual,
    toast: {
      ...actual.toast,
      error: (title: string): string => {
        raised.push(title);
        return `toast-${raised.length}`;
      },
    },
  };
});
vi.mock('./api/contract-api', async (original) => {
  const actual = await original<Record<string, unknown>>();
  return {
    ...actual,
    saveHiringPaperSettings: vi.fn(async (body: SaveHiringPaperSettingsInput) => {
      saved.push(body);
      if (refuse.with !== null) throw refuse.with;
      return { ...DTO, ...body, version: (body.version ?? -1) + 1 };
    }),
  };
});

const {
  HiringPaperSettingsCard,
  draftChanged,
  firstPartyIncomplete,
  lastSavedText,
  paperList,
  settingProblem,
  valuesOf,
} = await import('./components/HiringPaperSettingsCard');
const { hiringPaperSettingsKey, useSaveHiringPaperSettings } =
  await import('./api/contract-queries');
const { isCompanyVariable, isPaperSettingIssue } = await import('./api/contract-api');

const HERE = dirname(fileURLToPath(import.meta.url));
const code = (path: string): string =>
  readFileSync(resolve(HERE, path), 'utf8')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/^\s*\/\/.*$/gm, '');
const CARD = code('components/HiringPaperSettingsCard.tsx');
const LIST = code('pages/TemplatesListPage.tsx');
/** The api's variable catalog, as text: the browser and the issue lines name the facts from it. */
const CATALOG = readFileSync(
  resolve(HERE, '../../../../../api/src/modules/hr/contracts/shared/variable-catalog.ts'),
  'utf8',
);

const DTO: HiringPaperSettingsDto = {
  headOfficeAddress: 'شارع التجربة، المدينة',
  legalRepresentativeName: 'المستشار التجريبي',
  signatoryName: 'منير سامح التجريبي',
  insuranceNumber: '0000002',
  insuredBasicWage: '0003',
  insuranceAddress: '12 شارع العينة',
  payrollBankName: 'بنك التجربة',
  payrollBankCode: '00004',
  version: 3,
  canEdit: true,
  updatedAt: '2026-12-06T12:05:00.000Z',
  usedBy: [
    {
      key: 'egycash.hiring.contract',
      name: { ar: 'عقد عمل محدد المدة', en: 'Fixed-term contract' },
      usesSettings: true,
      held: false,
    },
    {
      key: 'egycash.hiring.bank-letter',
      name: { ar: 'خطاب بنك', en: 'Bank letter' },
      usesSettings: true,
      held: false,
    },
  ],
};

const render = (dto: HiringPaperSettingsDto | Error, locale: Locale = 'ar'): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
    },
  });
  // `retryOnMount: false`: a failed read is shown as failed, not fetched again on this render.
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false, retryOnMount: false } },
  });
  if (dto instanceof Error) {
    // A first read that failed: the query holds the error and no data.
    client
      .getQueryCache()
      .build(client, { queryKey: hiringPaperSettingsKey })
      .setState({ status: 'error', error: dto, fetchStatus: 'idle', errorUpdateCount: 1 });
  } else {
    client.setQueryData(hiringPaperSettingsKey, dto);
  }
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={client}>
        <HiringPaperSettingsCard />
      </QueryClientProvider>
    </Provider>,
  );
};

describe('«بيانات الشركة في أوراق التعيين» on «قوالب العقود»', () => {
  it('sits on the templates page, before the branding card', () => {
    expect(LIST).toContain('<HiringPaperSettingsCard />');
    expect(LIST.indexOf('<HiringPaperSettingsCard />')).toBeLessThan(
      LIST.indexOf('<BrandingCard />'),
    );
  });

  it('shows the three groups, each fact with its label and hint', () => {
    const html = render(DTO);
    for (const group of ['contract', 'formOne', 'bankLetter']) {
      expect(html).toContain(`data-paper-settings-group="${group}"`);
      expect(html).toContain(translate('ar', `contracts.paperSettings.group.${group}`));
    }
    for (const def of HIRING_PAPER_SETTING_FIELDS) {
      expect(html).toContain(`data-paper-setting="${def.field}"`);
      expect(html).toContain(translate('ar', `contracts.paperSettings.field.${def.field}`));
    }
    expect(html).toContain(translate('ar', 'contracts.paperSettings.title'));
    // The figures' boxes: the shared numbers-only rule — left to right, numeric — and no
    // `maxLength` to cut a pasted number short; the text boxes keep theirs.
    for (const def of HIRING_PAPER_SETTING_FIELDS) {
      const input =
        new RegExp(`<input[^>]*data-paper-setting="${def.field}"[^>]*>`).exec(html)?.[0] ?? '';
      if (def.kind === 'digits') {
        expect(input, def.field).toContain('data-input-rule="integer"');
        expect(input, def.field).toContain('dir="ltr"');
        expect(input, def.field).toMatch(/inputmode="numeric"/i);
        expect(input, def.field).not.toMatch(/maxlength/i);
      } else {
        expect(input, def.field).toContain('dir="rtl"');
        expect(input, def.field).toContain(`maxLength="${def.max}"`);
      }
      // Tied to its label: a screen reader names every box.
      expect(input, def.field).toContain(`id="paper-setting-${def.field}"`);
      expect(html, def.field).toContain(`for="paper-setting-${def.field}"`);
      expect(input, def.field).not.toContain('aria-invalid');
    }
    // The contract's first party is marked required — and nothing else.
    expect(html.match(/<span class="text-red-500"> \*<\/span>/g)).toHaveLength(3);
    for (const field of ['headOfficeAddress', 'legalRepresentativeName', 'signatoryName']) {
      expect(html).toMatch(
        new RegExp(`for="paper-setting-${field}"[^>]*>[^<]*<span class="text-red-500"> \\*</span>`),
      );
    }
    expect(html).not.toContain('data-paper-settings-notice="neverSaved"');
    expect(html).not.toContain('data-paper-settings-notice="readOnly"');
    expect(html).not.toContain('data-paper-settings-notice="firstPartyIncomplete"');
  });

  it('turns the box itself red on a wrong value, and says why under it', () => {
    const html = render({ ...DTO, insuranceNumber: '00000012', headOfficeAddress: 'شارع <b>' });
    for (const field of ['insuranceNumber', 'headOfficeAddress']) {
      const input =
        new RegExp(`<input[^>]*data-paper-setting="${field}"[^>]*>`).exec(html)?.[0] ?? '';
      expect(input, field).toContain('aria-invalid="true"');
    }
    expect(html).toContain(translate('ar', 'contracts.paperSettings.invalid.insuranceNumber'));
    expect(html).toContain(
      translate('ar', 'contracts.paperSettings.invalid.text').replace(/[<>&]/g, (c) =>
        c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&amp;',
      ),
    );
  });

  it('says no contract is issued whenever the first party is incomplete, saved or not', () => {
    const html = render({ ...DTO, signatoryName: '' });
    expect(html).toContain('data-paper-settings-notice="firstPartyIncomplete"');
    expect(html).not.toContain('data-paper-settings-notice="neverSaved"');
    expect(firstPartyIncomplete(valuesOf({ ...DTO, legalRepresentativeName: '  ' }))).toBe(true);
    // A form's fact left empty is no contract's business.
    expect(firstPartyIncomplete(valuesOf({ ...DTO, payrollBankCode: '' }))).toBe(false);
    expect(translate('ar', 'contracts.paperSettings.firstPartyIncomplete')).toContain(
      'لا يصدر عقد',
    );
  });

  it('says so when the first read failed, and offers a retry — never an endless spinner', () => {
    const html = render(new ApiError('INTERNAL', 'Unexpected error', 500));
    expect(html).toContain('data-paper-settings-notice="loadFailed"');
    expect(html).toContain(translate('ar', 'common.error.title'));
    expect(html).toContain('<button');
    expect(html).not.toContain('data-hiring-paper-settings="true"');
  });

  it('waits while a save is out, so nothing typed meanwhile is overwritten', () => {
    expect(CARD).toContain('const locked = !data.canEdit || save.isPending;');
    expect(CARD.match(/disabled=\{locked\}/g)).toHaveLength(2);
  });

  it('says the forms print blank and no contract is issued while nothing was ever saved', () => {
    const blank = Object.fromEntries(HIRING_PAPER_SETTING_FIELDS.map((def) => [def.field, '']));
    const html = render({ ...DTO, ...blank, version: null, updatedAt: null });
    expect(html).toContain('data-paper-settings-notice="neverSaved"');
    expect(translate('ar', 'contracts.paperSettings.neverSaved')).toContain(
      'ولا يصدر عقد حتى يُستكمل الطرف الأول',
    );
  });

  it('is read-only without the grant company-wide, and says why', () => {
    const html = render({ ...DTO, canEdit: false });
    expect(html).toContain('data-paper-settings-notice="readOnly"');
    expect(html.match(/<input[^>]*disabled=""/g)).toHaveLength(HIRING_PAPER_SETTING_FIELDS.length);
    expect(html).not.toContain('<button');
    expect(translate('ar', 'contracts.paperSettings.readOnly')).toContain(
      '«إدارة قوالب العقود» على مستوى الشركة',
    );
  });

  it('names a paper whose text was edited — it prints what is written in it', () => {
    const html = render({
      ...DTO,
      usedBy: [{ ...DTO.usedBy[1]!, usesSettings: false }],
    });
    expect(html).toContain('data-paper-settings-edited="egycash.hiring.bank-letter"');
    expect(html).toContain(
      translate('ar', 'contracts.paperSettings.usedByEdited', { name: 'خطاب بنك' }),
    );
    expect(html).not.toContain('data-paper-settings-held');
  });

  it('names apart a paper still at its previous text — the copy of the facts was held', () => {
    const html = render({
      ...DTO,
      usedBy: [{ ...DTO.usedBy[1]!, usesSettings: false, held: true }],
    });
    expect(html).toContain('data-paper-settings-held="egycash.hiring.bank-letter"');
    expect(html).toContain(
      translate('ar', 'contracts.paperSettings.usedByHeld', { name: 'خطاب بنك' }),
    );
    // Not called somebody's edit: that would invite an edit, which keeps it out of the copy.
    expect(html).not.toContain('data-paper-settings-edited');
  });

  it('lists the papers that print the facts, and the last save in Latin figures', () => {
    const html = render(DTO);
    expect(html).toContain(
      translate('ar', 'contracts.paperSettings.usedBy', { papers: 'عقد عمل محدد المدة، خطاب بنك' }),
    );
    expect(lastSavedText('2026-12-06T12:05:00.000Z')).toBe('6/12/2026 14:05');
    expect(html).toContain('6/12/2026 14:05');
    expect(html).not.toMatch(/[\u0660-\u0669]/);
    // In English, with an English comma.
    expect(render(DTO, 'en')).toContain(
      translate('en', 'contracts.paperSettings.usedBy', {
        papers: 'Fixed-term contract, Bank letter',
      }),
    );
    expect(paperList(['a', 'b'], 'ar')).toBe('a، b');
  });

  it('folds Arabic-Indic typing to Latin, and checks each fact as the server does', () => {
    const def = (field: string) => HIRING_PAPER_SETTING_FIELDS.find((one) => one.field === field)!;
    // A figures' box goes through the shared rule: a number pasted from a phone loses its marks,
    // a letter is refused, and an eight-digit number is KEPT — so its message shows.
    expect(applyInputChange('integer', '', '\u200F٠٠٠٠٠٠٢')).toEqual({
      value: '0000002',
      reason: null,
    });
    expect(applyInputChange('integer', '', '000x').reason).toBe('numbersOnly');
    const pasted = applyInputChange('integer', '', '00000012');
    expect(pasted.value).toBe('00000012');
    expect(settingProblem(def('insuranceNumber'), pasted.value ?? '')).toBe(true);
    expect(settingProblem(def('insuranceNumber'), '\u200F0000002')).toBe(false);
    expect(settingProblem(def('headOfficeAddress'), 'شارع {{x}}')).toBe(true);
    expect(settingProblem(def('insuranceNumber'), '٠٠٠٠٠٠٢')).toBe(false);
    expect(settingProblem(def('insuranceNumber'), '00000012')).toBe(true);
    expect(settingProblem(def('insuredBasicWage'), '003')).toBe(true);
    expect(settingProblem(def('payrollBankCode'), 'ab')).toBe(true);
    expect(settingProblem(def('payrollBankCode'), '')).toBe(false);
    expect(valuesOf(DTO)).toEqual({
      headOfficeAddress: DTO.headOfficeAddress,
      legalRepresentativeName: DTO.legalRepresentativeName,
      signatoryName: DTO.signatoryName,
      insuranceNumber: DTO.insuranceNumber,
      insuredBasicWage: DTO.insuredBasicWage,
      insuranceAddress: DTO.insuranceAddress,
      payrollBankName: DTO.payrollBankName,
      payrollBankCode: DTO.payrollBankCode,
    });
  });

  it('counts a change as the server stores it — a trailing space is none, and saves nothing', () => {
    const values = valuesOf(DTO);
    expect(draftChanged({ ...values, signatoryName: `${DTO.signatoryName} ` }, values)).toBe(false);
    expect(draftChanged({ ...values, insuredBasicWage: '٠٠٠٣' }, values)).toBe(false);
    expect(draftChanged({ ...values, payrollBankName: 'بنك العينة' }, values)).toBe(true);
  });

  it('names each fact as the variable catalog does, in both languages', () => {
    for (const def of HIRING_PAPER_SETTING_FIELDS) {
      const line =
        CATALOG.split('\n').find((one) => one.includes(`key: '${def.placeholder}'`)) ?? '';
      const en = /en: '([^']*)'/.exec(line)?.[1];
      const ar = /ar: '([^']*)'/.exec(line)?.[1];
      expect(en, def.field).toBe(translate('en', `contracts.paperSettings.field.${def.field}`));
      expect(ar, def.field).toBe(translate('ar', `contracts.paperSettings.field.${def.field}`));
    }
  });

  it('sends the version it read, and on a stale save reads the latest copy and says so in place', () => {
    // The draft and the version it was read at — none before the first save.
    expect(CARD.replace(/\s+/g, ' ')).toContain(
      'save.mutateAsync({ ...draft, ...(readAt === null ? {} : { version: readAt }), })',
    );
    expect(CARD).toContain(
      "if (error instanceof ApiError && error.code === 'STALE_DOCUMENT') await reread();",
    );
    expect(CARD).toContain(
      'await client.refetchQueries({ queryKey: hiringPaperSettingsKey, exact: true });',
    );
    expect(CARD).toContain('data-paper-settings-notice="stale"');
    expect(translate('ar', 'contracts.paperSettings.stale')).toBe(
      'حفظ مستخدم آخر هذه البيانات بعد أن فتحتها. عُرضت أحدث نسخة؛ راجعها ثم احفظ مجدداً.',
    );
  });

  // A toast's title is one line, cut short with … past its width: the title is short, and what the
  // save changes is its description, which wraps. The save is a click: read from the card.
  it('says a save as a short title, with what it changes under it', () => {
    expect(CARD).toContain(
      "toast.success(t('contracts.paperSettings.savedTitle'), t('contracts.paperSettings.saved'));",
    );
    expect(CARD.match(/toast\.success\(/g)).toHaveLength(1);
    expect(translate('ar', 'contracts.paperSettings.savedTitle')).toBe('حُفظت بيانات الشركة.');
    expect(translate('ar', 'contracts.paperSettings.saved')).toBe(
      'تُطبع بها أوراق التعيين من الآن، ولا تتغير العقود التي صدرت.',
    );
    expect(translate('en', 'contracts.paperSettings.savedTitle')).toBe('Company facts saved.');
    expect(translate('en', 'contracts.paperSettings.saved')).toBe(
      'The hiring papers print them from now on; contracts already issued do not change.',
    );
  });

  it('has every word in both languages', () => {
    // The keys written out; a key built from the fact or the group is listed below.
    const keys = [...CARD.matchAll(/\bt\(\s*[`']([^`'$]+)/g)]
      .map((m) => m[1]!)
      .filter((key) => !key.endsWith('.'));
    const groups = ['contract', 'formOne', 'bankLetter'].map(
      (group) => `contracts.paperSettings.group.${group}`,
    );
    const dynamic = HIRING_PAPER_SETTING_FIELDS.flatMap((def) => [
      `contracts.paperSettings.field.${def.field}`,
      `contracts.paperSettings.hint.${def.field}`,
      ...(def.kind === 'digits' ? [`contracts.paperSettings.invalid.${def.field}`] : []),
    ]);
    const extra = [
      'contracts.create.companyIssue',
      'contracts.create.missingCompanyFacts',
      'contracts.paperSettings.invalid.text',
      'hiringPack.note.missingCompanyFacts',
      'hiringPack.note.missingCompanyFactsTitle',
    ];
    for (const key of [...keys, ...dynamic, ...groups, ...extra]) {
      for (const locale of ['ar', 'en'] as const)
        expect(translate(locale, key), `${locale} ${key}`).not.toBe(key);
    }
  });
});

describe('the save', () => {
  /** The hook, captured from one render, and the client it writes to. */
  const hook = () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    let captured: ReturnType<typeof useSaveHiringPaperSettings> | null = null;
    const Probe = (): null => {
      captured = useSaveHiringPaperSettings();
      return null;
    };
    renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    );
    return { client, save: captured! as ReturnType<typeof useSaveHiringPaperSettings> };
  };

  it('sends the whole set with the version, and puts the saved copy in the cache', async () => {
    saved.length = 0;
    refuse.with = null;
    const { client, save } = hook();
    const body = { ...valuesOf(DTO), version: 3 };
    await save.mutateAsync(body);
    expect(saved).toEqual([body]);
    expect(client.getQueryData<HiringPaperSettingsDto>(hiringPaperSettingsKey)?.version).toBe(4);
  });

  it('raises no global toast for a refusal — the card says it in place', async () => {
    raised.length = 0;
    refuse.with = new ApiError('STALE_DOCUMENT', 'Document was modified', 409);
    const { save } = hook();
    await expect(save.mutateAsync({ ...valuesOf(DTO), version: 2 })).rejects.toBeInstanceOf(
      ApiError,
    );
    expect(raised).toEqual([]);
    refuse.with = null;
  });

  it("is refreshed by somebody else's save, in real time", () => {
    expect(keysForTopic('hr.hiringPaperSettings')).toEqual([['hr', 'contracts']]);
  });
});

describe('a company fact is never typed for one person', () => {
  it("knows the company's facts by their source, and by their prefix before the catalog loads", () => {
    expect(isCompanyVariable('company.signatoryName')).toBe(true);
    expect(isCompanyVariable('company.name')).toBe(true);
    expect(isCompanyVariable('employee.fullName')).toBe(false);
    expect(
      isCompanyVariable('x.fact', [
        {
          key: 'x.fact',
          label: { ar: 'x', en: 'x' },
          source: 'company',
          sample: '',
          required: false,
        },
      ]),
    ).toBe(true);
    expect(isPaperSettingIssue({ placeholder: 'company.signatoryName' })).toBe(true);
    expect(isPaperSettingIssue({ placeholder: 'company.name' })).toBe(false);
  });
});
