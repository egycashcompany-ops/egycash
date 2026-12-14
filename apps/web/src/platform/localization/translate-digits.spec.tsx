// «الأرقام» — the catalogue's number params are written in the reader's digits (the owner's
// answer B of 8 December 2026).
//
//   • A param that is a NUMBER — `{{count}}`, `{{n}}`, a size, a page — is Latin for the default
//     reader and in English, and Arabic-Indic for an Arabic reader who chose them: shape only,
//     never grouped (`1671` / `١٦٧١`), the decimal mark and the minus as `ar-EG` writes them.
//   • A param that is a STRING is written as it is: an identifier — a code, a phone, a version, a
//     drawer's number — travels as a string, and so does a figure already formatted.
//   • Fleet («الحركة») is Latin whatever the reader chose: every `fleet.*` text, and every text a
//     Fleet page renders (`useT` inside `<LatinFigures>`).
//   • A file the browser makes is Latin (`withLatinFigures`).
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { describe, expect, it } from 'vitest';
import { type Locale } from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { withLatinFigures } from '../../shared/lib/format';
import { LatinFigures } from '../../shared/lib/figure-scope';
import { withReaderDigits } from '../../shared/lib/reader-digits-fixture';
import { translate } from './i18n';
import { useT } from './useT';

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(HERE, '../..');
const SOURCE = readFileSync(join(HERE, 'i18n.ts'), 'utf8');

const ARABIC_INDIC = /[٠-٩٫٬]/u;
/** The Arabic letter mark `ar-EG` writes before a minus sign. */
const ALM = '\u061C';
/** A count text outside Fleet: «{{count}} موظف». */
const COUNT = 'employees.list.count';

describe('a number param', () => {
  it('is Latin for the default reader — the number as it is, never grouped', () => {
    expect(translate('ar', COUNT, { count: 1671 })).toBe('1671 موظف');
    expect(translate('ar', COUNT, { count: 2.5 })).toBe('2.5 موظف');
    expect(translate('ar', COUNT, { count: -3 })).toBe('-3 موظف');
  });

  it('is Arabic-Indic for a reader who chose them — shape only, as `ar-EG` writes it', () => {
    withReaderDigits('arab', () => {
      expect(translate('ar', COUNT, { count: 1671 })).toBe('١٦٧١ موظف');
      expect(translate('ar', COUNT, { count: 2.5 })).toBe('٢٫٥ موظف');
      expect(translate('ar', COUNT, { count: -3 })).toBe(`${ALM}-٣ موظف`);
      expect(translate('ar', COUNT, { count: 0 })).toBe('٠ موظف');
    });
  });

  it('is Latin in English under both choices', () => {
    const english = (): string[] => [
      translate('en', COUNT, { count: 1671 }),
      translate('en', COUNT, { count: 2.5 }),
      translate('en', COUNT, { count: -3 }),
    ];
    expect(english()).toEqual(['1671 employees', '2.5 employees', '-3 employees']);
    expect(withReaderDigits('arab', english)).toEqual(english());
  });

  it('takes an override — Latin, whatever the reader chose', () => {
    withReaderDigits('arab', () => {
      expect(translate('ar', COUNT, { count: 1671 }, 'latn')).toBe('1671 موظف');
      expect(translate('ar', COUNT, { count: 1671 }, undefined)).toBe('١٦٧١ موظف');
    });
  });

  it('is Latin inside a file the browser makes, whoever makes it', () => {
    withReaderDigits('arab', () => {
      expect(withLatinFigures(() => translate('ar', COUNT, { count: 1671 }))).toBe('1671 موظف');
      expect(translate('ar', COUNT, { count: 1671 })).toBe('١٦٧١ موظف');
    });
  });
});

describe('a string param', () => {
  it('is written as it is — an identifier keeps its digits under both choices', () => {
    for (const system of ['latn', 'arab'] as const) {
      withReaderDigits(system, () => {
        // An invented mobile number and employee code, in their reserved shapes.
        expect(translate('ar', COUNT, { count: '01000001234' })).toBe('01000001234 موظف');
        expect(translate('ar', COUNT, { count: '9900012' })).toBe('9900012 موظف');
        // A figure already formatted is not formatted twice.
        expect(translate('ar', COUNT, { count: '١٢' })).toBe('١٢ موظف');
      });
    }
  });

  it('leaves a missing param as its placeholder, and a text with no params as it is', () => {
    withReaderDigits('arab', () => {
      expect(translate('ar', COUNT, {})).toContain('{{count}');
      expect(translate('ar', 'account.preferences.digits')).toBe('الأرقام');
    });
  });
});

/** Every Arabic `fleet.*` text with a placeholder, and the names of its placeholders. */
const fleetTemplates = (): { key: string; names: string[] }[] => {
  const start = SOURCE.indexOf('\nconst ar: Record<string, string> = {');
  const end = SOURCE.indexOf('\n};', start);
  expect(start, 'the Arabic catalogue is found').toBeGreaterThan(-1);
  return [...SOURCE.slice(start, end).matchAll(/^\s*'(fleet\.[^']+)':/gmu)]
    .map((m) => m[1] ?? '')
    .map((key) => ({
      key,
      names: [...translate('ar', key).matchAll(/\{\{(\w+)\}\}/gu)].map((m) => m[1] ?? ''),
    }))
    .filter(({ names }) => names.length > 0);
};

describe('Fleet («الحركة») is Latin whatever the reader chose', () => {
  it('writes every number param of every `fleet.*` text in Latin, in Arabic too', () => {
    const templates = fleetTemplates();
    // Not a ceiling: the Fleet texts with a placeholder today, and any new one.
    expect(templates.length).toBeGreaterThan(300);
    withReaderDigits('arab', () => {
      const offenders = templates.flatMap(({ key, names }) => {
        for (const value of [1671, 2.5, -3]) {
          const text = translate('ar', key, Object.fromEntries(names.map((name) => [name, value])));
          if (ARABIC_INDIC.test(text)) return [`${key}: ${text}`];
        }
        return [];
      });
      expect(offenders).toEqual([]);
    });
  });

  it('while a text outside Fleet, filled the same way, follows the reader — the control', () => {
    withReaderDigits('arab', () => {
      expect(translate('ar', COUNT, { count: 1671 })).toMatch(ARABIC_INDIC);
      expect(translate('ar', 'bulk.selected', { n: 3 })).toMatch(/٣/u);
    });
  });
});

/** What `useT` writes for `key` and `params`, rendered as a component would — inside `wrap`. */
const ProbeT = ({ k, params }: { k: string; params: Record<string, string | number> }) => {
  const t = useT();
  return <span>{t(k, params)}</span>;
};
const renderT = (
  locale: Locale,
  latinScope: boolean,
  k: string,
  params: Record<string, string | number>,
): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: {
      locale: { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const) },
    },
  });
  const probe = <ProbeT k={k} params={params} />;
  return renderToStaticMarkup(
    <Provider store={store}>{latinScope ? <LatinFigures>{probe}</LatinFigures> : probe}</Provider>,
  ).replace(/<\/?span>/gu, '');
};

describe('useT', () => {
  it('follows the reader outside the Latin scope, and is Latin inside it — Fleet’s pages', () => {
    expect(renderT('ar', false, 'bulk.selected', { n: 3 })).toBe(
      translate('ar', 'bulk.selected', { n: 3 }),
    );
    withReaderDigits('arab', () => {
      expect(renderT('ar', false, 'bulk.selected', { n: 3 })).toMatch(/٣/u);
      expect(renderT('ar', true, 'bulk.selected', { n: 3 })).toBe(
        translate('ar', 'bulk.selected', { n: 3 }, 'latn'),
      );
      expect(renderT('ar', true, 'bulk.selected', { n: 3 })).not.toMatch(ARABIC_INDIC);
      expect(renderT('en', false, 'bulk.selected', { n: 3 })).toBe(
        translate('en', 'bulk.selected', { n: 3 }),
      );
    });
  });
});

/**
 * The identifiers a screen hands the catalogue as a string — a number that NAMES a thing keeps
 * its own digits — word for word. A new one joins this list.
 */
const IDENTIFIER_SITES: Readonly<Record<string, readonly string[]>> = {
  // A gold drawer's number is its label («درج 12»).
  'modules/gold/pages/GoldVaultsBoardPage.tsx': [
    "t('gold.vaults.drawerTitle', { number: String(data.drawer.number) })",
  ],
  'modules/gold/components/BarPicker.tsx': ["number: String(bar.currentDrawerNumber ?? '—'),"],
  'modules/gold/components/DrawerCell.tsx': [
    "t('gold.common.drawerNumber', { number: String(number) }),",
  ],
  'modules/gold/components/ReceivingEditorDialog.tsx': [
    "t('gold.common.drawerNumber', { number: String(drawer.number) })",
  ],
  'modules/gold/pages/GoldBarsPage.tsx': [
    "t('gold.common.drawerNumber', { number: String(b.currentDrawerNumber ?? '—') })",
  ],
  'modules/gold/pages/GoldVaultSettingsPage.tsx': [
    "t('gold.vaultSettings.rangeHint', { from: String(from), to: String(to), count: total })",
    'start: String(existingStart),',
    'from: String(previewData.from ?? 0),',
    'to: String(previewData.to ?? 0),',
  ],
  'modules/gold/pages/GoldKeysPage.tsx': [
    "drawer: String(row.drawerNumber ?? '—'),",
    "t('gold.common.drawerNumber', { number: String(k.drawerNumber ?? '—') })",
    "t('gold.common.drawerNumber', { number: String(drawer.number) })",
  ],
  // A template's version and a job offer's revision name the version, they do not count.
  'modules/hr/contracts/pages/TemplateEditorPage.tsx': [
    "t('contracts.templates.forked', { version: String(updated.templateVersion) })",
  ],
  'modules/hr/contracts/pages/TemplatesListPage.tsx': [
    "t('contracts.templates.publishedShort', { version: String(x.publishedTemplateVersion) })",
  ],
  'modules/system-admin/notification-templates/pages/TemplateDetailPage.tsx': [
    "t('systemAdmin.templates.savedAsVersion', { version: String(next.version) })",
  ],
  'modules/hr/recruitment/job-offers/pages/JobOfferDetailPage.tsx': [
    "t('offers.detail.revision', { n: String(o.revisionNumber) })",
    "t('offers.detail.revisionN', { n: String(rev.revisionNumber) })",
  ],
  // A duplicate's serial on another ATM line, and a machine's fingerprint algorithm version.
  'modules/atm/components/settlements/DuplicateNote.tsx': [
    "serial: match.serial === null ? '—' : String(match.serial),",
  ],
  // The voided serial's replacement — the Note's number (`serialText`, Latin grouped).
  'modules/atm/pages/PreparationPage.tsx': [
    "t('atm.prep.voidedSerial', { serial: serialText(hit.line.serial) })",
  ],
  'modules/it/pages/FingerprintMachinesPage.tsx': [
    "t('it.fp.move.otherAlgorithm', { v: String(m.fpVersion ?? '?') })",
  ],
  // MONEY: a banknote's face value is an amount, Latin for every reader (decision 3).
  'modules/atm/components/settlements/CapturePanel.tsx': ["d: String(slot?.denomination ?? '—'),"],
  'modules/atm/components/settlements/ControlDataTab.tsx': ["d: String(seal.denomination ?? '—'),"],
  'modules/atm/components/settlements/PlanLinePanel.tsx': [
    "{t('atm.plan.panel.denominationTotal', { d: String(d) })}",
    "label={t('atm.plan.panel.denominationTotal', { d: String(d) })}",
  ],
  'modules/atm/components/settlements/StandardLoadsDialog.tsx': [
    "{t('atm.layouts.standardLoads.denomination', { d: String(d) })}",
    "aria-label={t('atm.layouts.standardLoads.denomination', { d: String(d) })}",
  ],
  'modules/atm/pages/SettlementPlanPage.tsx': ['d: String(row.denomination),'],
};

describe('an identifier handed to the catalogue', () => {
  it('travels as a string', () => {
    for (const [file, sites] of Object.entries(IDENTIFIER_SITES)) {
      const code = readFileSync(join(WEB, file), 'utf8');
      for (const site of sites) expect(code, `${file}: ${site}`).toContain(site);
    }
  });
});
