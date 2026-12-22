// «تظهر النهارده» (the owner, 2026-12-09): an open operation whose work day (06:00 Cairo to 06:00)
// has passed is on no board, so nothing may be opened, moved or reopened onto such a day — it would
// be born hidden. These pin, on the screens that send one:
//
//   · the replenishment form's force date and the maintenance form's open time carry the current
//     work day as their `min`, and a value before it is the field's error, in the server's words;
//   · the edit dialogs' open time carries the same `min`, and its error is the server's «move»
//     refusal;
//   · every one of those submits stops on a past value BEFORE it sends;
//   · a refusal the server words still reaches the reader in those words (the shared toast).
//
// The done pages' reopen is `done-pages.spec.tsx`. Every code and name below is synthetic.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ATM_PAST_WORK_DAY_MESSAGES,
  ErrorCodes,
  type AtmMaintenanceDto,
  type AtmReplenishmentDto,
  type Locale,
} from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { translate } from '../../platform/localization/i18n';
import { ApiError } from '../../shared/lib/api-client';
import { queryClient } from '../../shared/lib/query-client';
import { toast } from '../../shared/ui/toast/toast-store';
import { OpenReplenishmentsForm } from './components/OpenReplenishmentsForm';
import { OpenMaintenancesForm } from './components/OpenMaintenancesForm';
import { EditReplenishmentDialog } from './components/ReplenishmentDialogs';
import { EditMaintenanceDialog } from './components/MaintenanceDialogs';
import { openTimeMin, toLocalInputValue } from './lib/open-time-input';
import {
  useOpenAtmMaintenances,
  useReopenAtmMaintenance,
  useReopenAtmReplenishment,
  useUpdateAtmReplenishment,
} from './api/atm-queries';
import type * as AtmApiModule from './api/atm-api';

// `Dialog` portals into `document.body`; the suite runs without a DOM.
(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});

/** The server's refusal of a past work day: a business rule, in its own sentence. */
const refused = (message: string): ApiError =>
  new ApiError(ErrorCodes.BUSINESS_RULE_VIOLATION, message, 422, undefined, 'req-spec');

let failure: () => ApiError = () => refused(ATM_PAST_WORK_DAY_MESSAGES.reopen);

vi.mock('./api/atm-api', async () => {
  const actual = await vi.importActual<typeof AtmApiModule>('./api/atm-api');
  return {
    ...actual,
    reopenReplenishment: (): Promise<never> => Promise.reject(failure()),
    reopenMaintenance: (): Promise<never> => Promise.reject(failure()),
    updateReplenishment: (): Promise<never> => Promise.reject(failure()),
    openMaintenances: (): Promise<never> => Promise.reject(failure()),
  };
});

afterEach(() => {
  vi.resetAllMocks().restoreAllMocks();
  failure = () => refused(ATM_PAST_WORK_DAY_MESSAGES.reopen);
});

const t = (key: string): string => translate('ar', key);

// 10:00 Cairo on 9 December 2026 (UTC+2); 02:00 and 06:00 on the 10th.
const NOW = new Date('2026-12-09T08:00:00.000Z');
const TWO_AM = new Date('2026-12-10T00:00:00.000Z');
const SIX_AM = new Date('2026-12-10T04:00:00.000Z');

const render = (node: ReactNode, locale: Locale = 'ar'): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer },
    preloadedState: { locale: { locale, dir: (locale === 'ar' ? 'rtl' : 'ltr') as 'rtl' | 'ltr' } },
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={client}>{node}</QueryClientProvider>
    </Provider>,
  );
};

/** The one input of `type`, from its tag to its end. */
const inputOf = (markup: string, type: string): string => {
  const at = markup.indexOf(`type="${type}"`);
  expect(at, `the ${type} box is rendered`).toBeGreaterThan(-1);
  return markup.slice(markup.lastIndexOf('<input', at), markup.indexOf('>', at) + 1);
};

describe('the replenishment form’s force date', () => {
  it('starts at the current work day — today, or a day ahead, is no error', () => {
    const markup = render(<OpenReplenishmentsForm defaultDate="2026-12-09" now={NOW} />);
    expect(inputOf(markup, 'date')).toContain('min="2026-12-09"');
    expect(inputOf(markup, 'date')).not.toContain('aria-invalid');
    expect(markup).not.toContain(t('atm.workDay.pastOpen'));
    expect(render(<OpenReplenishmentsForm defaultDate="2026-12-11" now={NOW} />)).not.toContain(
      t('atm.workDay.pastOpen'),
    );
  });

  it('refuses a date before it — in the server’s words, on the field', () => {
    const markup = render(<OpenReplenishmentsForm defaultDate="2026-12-08" now={NOW} />);
    expect(markup).toContain(ATM_PAST_WORK_DAY_MESSAGES.open);
    expect(inputOf(markup, 'date')).toContain('aria-invalid="true"');
    // …and in the reader's language.
    expect(render(<OpenReplenishmentsForm defaultDate="2026-12-08" now={NOW} />, 'en')).toContain(
      translate('en', 'atm.workDay.pastOpen'),
    );
  });

  it('keeps yesterday’s date open through the night, and refuses it from 06:00', () => {
    const night = render(<OpenReplenishmentsForm defaultDate="2026-12-09" now={TWO_AM} />);
    expect(inputOf(night, 'date')).toContain('min="2026-12-09"');
    expect(night).not.toContain(t('atm.workDay.pastOpen'));
    const morning = render(<OpenReplenishmentsForm defaultDate="2026-12-09" now={SIX_AM} />);
    expect(inputOf(morning, 'date')).toContain('min="2026-12-10"');
    expect(morning).toContain(t('atm.workDay.pastOpen'));
  });

  it('starts, untouched, at the current work day — not the calendar date — and moves on with it at 06:00', () => {
    // 10:00 on the 9th: the work day is the calendar date.
    expect(inputOf(render(<OpenReplenishmentsForm now={NOW} />), 'date')).toContain(
      'value="2026-12-09"',
    );
    // 02:00 on the 10th: still the 9th's work day — the date that opens now, on «اليوم».
    const night = render(<OpenReplenishmentsForm now={TWO_AM} />);
    expect(inputOf(night, 'date')).toContain('value="2026-12-09"');
    expect(night).not.toContain(t('atm.workDay.pastOpen'));
    // 06:00: the box the reader never touched moved on — no stale date turns red.
    const morning = render(<OpenReplenishmentsForm now={SIX_AM} />);
    expect(inputOf(morning, 'date')).toContain('value="2026-12-10"');
    expect(morning).not.toContain(t('atm.workDay.pastOpen'));
  });
});

describe('the maintenance form’s open time', () => {
  it('carries the current work day’s 06:00 as its min — empty (now) is no error', () => {
    const markup = render(<OpenMaintenancesForm now={NOW} />);
    expect(inputOf(markup, 'datetime-local')).toContain(`min="${openTimeMin(NOW)}"`);
    expect(markup).not.toContain(t('atm.workDay.pastOpen'));
    // At 02:00 the floor is still yesterday's 06:00.
    expect(inputOf(render(<OpenMaintenancesForm now={TWO_AM} />), 'datetime-local')).toContain(
      `min="${openTimeMin(NOW)}"`,
    );
  });
});

describe('the edit dialogs’ open time', () => {
  const common = {
    id: '650000000000000000000a61',
    branchId: '650000000000000000000104',
    machineId: '650000000000000000000b61',
    machineCode: '99990601',
    bankName: 'SYN BANK',
    machineName: 'SYN 99990601',
    zone: '',
    area: 'SYN AREA',
    openedAt: NOW.toISOString(),
    closedAt: null,
    leaderName: null,
    openedByName: 'SYN OPERATOR',
    closedByName: null,
    version: 1,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  };
  const rep: AtmReplenishmentDto = { ...common, scheduleTime: '10:30' };
  const maint: AtmMaintenanceDto = {
    ...common,
    serviceType: 'SYN SERVICE',
    notes: null,
    referenceNumber: null,
    source: 'manual',
    mailTicketId: null,
    leaderEmployeeId: null,
  };

  it('carries the current work day’s 06:00 as its min, on both kinds', () => {
    const repMarkup = render(
      <EditReplenishmentDialog open rows={[rep]} now={NOW} onClose={() => undefined} />,
    );
    expect(inputOf(repMarkup, 'datetime-local')).toContain(`min="${openTimeMin(NOW)}"`);
    const maintMarkup = render(
      <EditMaintenanceDialog open rows={[maint]} now={NOW} onClose={() => undefined} />,
    );
    expect(inputOf(maintMarkup, 'datetime-local')).toContain(`min="${openTimeMin(NOW)}"`);
  });

  it('lets a dialog held open across 06:00 keep the row’s own time — its min goes down to it', () => {
    // Opened at 20:00 on the 9th; at 06:00 on the 10th its work day has passed. Left as the box
    // shows it, the time is no move: the browser must not refuse the save for it.
    const evening = '2026-12-09T18:00:17.250Z';
    const own = toLocalInputValue(evening);
    const repMarkup = render(
      <EditReplenishmentDialog
        open
        rows={[{ ...rep, openedAt: evening }]}
        now={SIX_AM}
        onClose={() => undefined}
      />,
    );
    expect(inputOf(repMarkup, 'datetime-local')).toContain(`min="${own}"`);
    const maintMarkup = render(
      <EditMaintenanceDialog
        open
        rows={[{ ...maint, openedAt: evening }]}
        now={SIX_AM}
        onClose={() => undefined}
      />,
    );
    expect(inputOf(maintMarkup, 'datetime-local')).toContain(`min="${own}"`);
  });

  it('words a refused move as the server does', () => {
    expect(t('atm.workDay.pastMove')).toBe(ATM_PAST_WORK_DAY_MESSAGES.move);
  });
});

describe('every submit stops on a past work day before it sends', () => {
  // A static render cannot press a button; the order of the submit's steps is read from the source.
  const source = (file: string): string =>
    readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), file), 'utf8');
  /** The submit handler of a component, from `const submit` to its first send. */
  const submitOf = (file: string, from = 0): string => {
    const text = source(file);
    const at = text.indexOf('const submit = async', from);
    expect(at, `${file} has a submit`).toBeGreaterThan(-1);
    return text.slice(at, text.indexOf('mutateAsync', at));
  };

  it.each([
    ['components/OpenReplenishmentsForm.tsx', 'isPastForceDate(pickedDate, new Date())'],
    ['components/OpenMaintenancesForm.tsx', 'isPastOpenTime(openedAt, new Date())'],
    [
      'components/ReplenishmentDialogs.tsx',
      'isPastOpenTimeMove(openedAt, ownOpenedAt, new Date())',
    ],
    ['components/MaintenanceDialogs.tsx', 'isPastOpenTimeMove(openedAt, ownOpenedAt, new Date())'],
  ])('%s', (file, check) => {
    const dialogs = file.endsWith('Dialogs.tsx');
    // The dialogs' files hold the edit after another dialog: read the edit's own submit.
    const from = dialogs ? source(file).indexOf('export const Edit') : 0;
    const submit = submitOf(file, from);
    expect(submit).toContain(check);
    expect(submit).toMatch(/\) return;/);
  });
});

describe('what the submits send', () => {
  const source = (file: string): string =>
    readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), file), 'utf8');

  it('the open form sends no date until the reader picks one — the box shows the work day, now', () => {
    expect(source('components/OpenReplenishmentsForm.tsx')).toContain(
      'forceDate: forceDateToSend(pickedDate)',
    );
  });

  it.each(['components/ReplenishmentDialogs.tsx', 'components/MaintenanceDialogs.tsx'])(
    '%s: the single edit sends the open time only when the reader changed it',
    (file) => {
      const text = source(file);
      const edit = text.slice(text.indexOf('export const Edit'));
      const single = edit.slice(edit.indexOf('updateOne.mutateAsync'), edit.indexOf('} else {'));
      expect(single).toContain('...changedOpenTime(openedAt, ownOpenedAt)');
      expect(single).not.toContain('new Date(openedAt)');
    },
  );
});

describe('a refusal the server words reaches the reader in its words', () => {
  /** Render once to get a hook's mutation, the way a page holds it. */
  const held = <T,>(hook: () => T): T => {
    let result: T | undefined;
    const Probe = (): null => {
      result = hook();
      return null;
    };
    renderToStaticMarkup(
      createElement(QueryClientProvider, { client: queryClient }, createElement(Probe)),
    );
    if (result === undefined) throw new Error('the hook did not run');
    return result;
  };

  it.each([
    ['a replenishment’s reopen', ATM_PAST_WORK_DAY_MESSAGES.reopen],
    ['a maintenance’s reopen', ATM_PAST_WORK_DAY_MESSAGES.reopen],
    ['an open time moved', ATM_PAST_WORK_DAY_MESSAGES.move],
    ['a maintenance opened', ATM_PAST_WORK_DAY_MESSAGES.open],
  ] as const)('%s', async (what, message) => {
    failure = () => refused(message);
    const errors = vi.spyOn(toast, 'error').mockImplementation(() => 'toast');
    const run =
      what === 'a replenishment’s reopen'
        ? held(useReopenAtmReplenishment).mutateAsync({ id: 'r1', version: 1 })
        : what === 'a maintenance’s reopen'
          ? held(useReopenAtmMaintenance).mutateAsync({ id: 'm1', version: 1 })
          : what === 'an open time moved'
            ? held(useUpdateAtmReplenishment).mutateAsync({
                id: 'r1',
                body: { openedAt: '2026-12-01T08:00:00.000Z', version: 1 },
              })
            : held(useOpenAtmMaintenances).mutateAsync({
                rows: [{ machineCode: '99990601', serviceType: null, referenceNumber: null }],
                openedAt: '2026-12-01T08:00:00.000Z',
              });
    await expect(run).rejects.toBeInstanceOf(Error);
    expect(errors).toHaveBeenCalledWith(message);
  });
});
