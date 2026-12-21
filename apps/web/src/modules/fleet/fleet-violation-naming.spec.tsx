// «تحديد السائق»: how a reader names the driver of a «مجهول» fine (owner, 2026-12-14, B3, B5).
//
// What this file defends:
//   1. THE LIST IS THE SERVER'S. The dialog offers the choices endpoint's drivers, by name and
//      code, and nobody else — never the roster, which a branch user may not read.
//   2. A PICK IS CONFIRMED. «التالي» leads to a question; only «تأكيد» sends anything.
//   3. WHAT IS SENT is the driver and the row's version, to `PATCH /:id/driver`, and the board is
//      read again afterwards.
//   4. THE TWO REFUSALS are said in words: named already (409), or a driver outside the branch (400).
//
// The suite has no DOM, so each step is drawn on its own (`NameDriverDialogView`).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ErrorCodes,
  FLEET_VIOLATION_DRIVER_OUTSIDE_BRANCH,
  type FleetViolationDriverChoiceDto,
  type FleetViolationDto,
  type Locale,
  type MeDto,
} from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { translate } from '../../platform/localization/i18n';

// Dialogs portal into `document.body`, which this suite has no DOM for.
(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
vi.mock('../../shared/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  get: vi.fn(() => Promise.resolve([])),
  patch: vi.fn(() => Promise.resolve({})),
}));
const { ApiError, get, patch } = await import('../../shared/lib/api-client');
const { nameViolationDriver, violationDriverChoices } = await import('./api/fleet-api');
const { useNameViolationDriver } = await import('./api/fleet-queries');
const {
  NameDriverDialogView,
  NameViolationDriverDialog,
  nameDriverLabel,
  nameDriverOptions,
  nameDriverRefusal,
} = await import('./components/ViolationDialogs');

const HERE = dirname(fileURLToPath(import.meta.url));
/** Every violations query sits under this key (`fleetKeys.violations`). */
const VIOLATIONS = ['fleet', 'violations'] as const;
const t = (key: string, vars?: Record<string, string>): string => translate('ar', key, vars);

const FINE: FleetViolationDto = {
  id: 'vio-unknown',
  kind: 'driver',
  vehicleId: '650000000000000000000001',
  vehicleCode: '168',
  violationTypeId: '650000000000000000000031',
  amount: 400,
  year: null,
  count: null,
  unitValue: null,
  date: '2026-02-01T00:00:00.000Z',
  filedYear: null,
  homeVehicleId: null,
  driverEmployeeId: null,
  driverName: null,
  collected: false,
  fromOldBook: false,
  driverNamedBy: null,
  driverNamedAt: null,
  namedByMe: false,
  namedDriver: null,
  canNameDriver: false,
  version: 3,
  createdAt: '2026-02-01T00:00:00.000Z',
  updatedAt: '2026-02-01T00:00:00.000Z',
};

const E1 = '650000000000000000000011';
const E2 = '650000000000000000000012';
const CHOICES: FleetViolationDriverChoiceDto[] = [
  { employeeId: E1, code: '7001', fullNameAr: 'سائق تجريبي أول', exited: false },
  { employeeId: E2, code: '7002', fullNameAr: 'سائق تجريبي سابق', exited: true },
];

const store = () =>
  configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as Locale, dir: 'rtl' as const },
      auth: {
        me: {
          id: 'u1',
          permissions: { 'fleetViolation.nameDriver': 'branch' },
        } as unknown as MeDto,
        status: 'signedIn' as const,
      },
    },
  });

type ViewProps = Parameters<typeof NameDriverDialogView>[0];
const noop = (): void => undefined;
const view = (over: Partial<ViewProps> = {}): string =>
  renderToStaticMarkup(
    <Provider store={store()}>
      <NameDriverDialogView
        violation={FINE}
        step="choose"
        picked=""
        choices={CHOICES}
        loading={false}
        loadError={null}
        refusal={null}
        saving={false}
        onPick={noop}
        onNext={noop}
        onBack={noop}
        onConfirm={noop}
        onClose={noop}
        {...over}
      />
    </Provider>,
  );

/** The opening tag of the element carrying `hook`. */
const tagOf = (markup: string, hook: string): string => {
  const at = markup.indexOf(hook);
  return markup.slice(markup.lastIndexOf('<', at), markup.indexOf('>', at) + 1);
};

describe('the list is the choices endpoint’s, by name and code', () => {
  it('labels a driver by name, then code, then «ترك العمل» if he left', () => {
    const exited = t('fleet.violations.nameDriver.exited');
    expect(nameDriverLabel(CHOICES[0]!, exited)).toBe('سائق تجريبي أول · 7001');
    expect(nameDriverLabel(CHOICES[1]!, exited)).toBe('سائق تجريبي سابق · 7002 · ترك العمل');
    expect(nameDriverOptions(CHOICES, exited).map((option) => option.value)).toEqual([E1, E2]);
  });

  it('opens at the list, headed «تحديد السائق», with «التالي» shut until a driver is picked', () => {
    const markup = view();
    expect(t('fleet.violations.nameDriver.title')).toBe('تحديد السائق');
    expect(markup).toContain('تحديد السائق');
    expect(markup).toContain('data-name-driver-step="choose"');
    expect(markup).toContain('data-searchable-select="name-driver-select"');
    expect(markup).toContain('سائق تجريبي أول · 7001');
    expect(markup).toContain('سائق تجريبي سابق · 7002 · ترك العمل');
    expect(tagOf(markup, 'data-name-driver-next')).toContain('disabled=""');
    expect(markup, 'no confirm before a pick').not.toContain('data-name-driver-confirm');
  });

  it('names the fine: its car and its day, in Latin digits', () => {
    const markup = view();
    expect(markup).toContain('168');
    expect(markup).toContain('2026/02/01');
  });

  it('gives the choosing step the tall body, so a list of seven drivers or more is not cut', () => {
    // From seven choices the list is the searchable one, opened inside the body: the short body
    // (70% of the screen, scrolled) cut it to a single name. The confirm step is one sentence.
    expect(view()).toContain('min-h-[65vh]');
    const confirm = view({ step: 'confirm', picked: E1 });
    expect(confirm).not.toContain('min-h-[65vh]');
    expect(confirm).toContain('max-h-[70vh]');
  });

  it('opens «التالي» once a driver is picked', () => {
    expect(tagOf(view({ picked: E1 }), 'data-name-driver-next')).not.toContain('disabled=""');
  });

  it('draws only the drivers the endpoint sent, read from its own query', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData([...VIOLATIONS, 'driver-choices', FINE.id], [CHOICES[0]]);
    const markup = renderToStaticMarkup(
      <Provider store={store()}>
        <QueryClientProvider client={qc}>
          <NameViolationDriverDialog violation={FINE} onClose={noop} />
        </QueryClientProvider>
      </Provider>,
    );
    expect(markup).toContain(`data-name-driver-dialog="${FINE.id}"`);
    expect(markup).toContain('data-name-driver-step="choose"');
    expect(markup).toContain('سائق تجريبي أول · 7001');
    expect(markup, 'not a driver the endpoint did not send').not.toContain('سائق تجريبي سابق');
  });

  it('draws nothing while no fine is being named', () => {
    const qc = new QueryClient();
    const markup = renderToStaticMarkup(
      <Provider store={store()}>
        <QueryClientProvider client={qc}>
          <NameViolationDriverDialog violation={null} onClose={noop} />
        </QueryClientProvider>
      </Provider>,
    );
    expect(markup).toBe('');
    const choices = qc.getQueryCache().find({ queryKey: [...VIOLATIONS, 'driver-choices', ''] });
    // `enabled` is an observer option, which `QueryOptions` does not type.
    expect((choices?.options as { enabled?: unknown } | undefined)?.enabled).toBe(false);
  });
});

describe('a pick is confirmed before anything is sent', () => {
  it('asks the question with the driver’s name and code, and offers «رجوع» and «تأكيد»', () => {
    const markup = view({ step: 'confirm', picked: E1 });
    expect(markup).toContain('data-name-driver-step="confirm"');
    expect(markup).toContain('data-name-driver-question="true"');
    expect(markup).toContain(
      t('fleet.violations.nameDriver.confirm', { name: 'سائق تجريبي أول · 7001' }),
    );
    expect(markup).toContain(t('fleet.violations.nameDriver.back'));
    expect(markup).toContain('data-name-driver-confirm="true"');
    expect(markup, 'the list is put away').not.toContain('name-driver-select');
  });

  it('sends the driver and the row’s version to PATCH /fleet/violations/:id/driver', async () => {
    await nameViolationDriver(FINE.id, { driverEmployeeId: E1, version: FINE.version });
    expect(patch).toHaveBeenCalledWith(`/fleet/violations/${FINE.id}/driver`, {
      driverEmployeeId: E1,
      version: 3,
    });
    await violationDriverChoices(FINE.id);
    expect(get).toHaveBeenCalledWith(`/fleet/violations/${FINE.id}/driver-choices`);
    const source = readFileSync(join(HERE, 'components/ViolationDialogs.tsx'), 'utf8');
    expect(source).toContain('body: { driverEmployeeId: picked, version: violation.version },');
  });

  it('reads the board again once the name is saved', async () => {
    const qc = new QueryClient();
    qc.setQueryData([...VIOLATIONS, 'list', { kind: 'driver' }], { items: [] });
    let mutation: ReturnType<typeof useNameViolationDriver> | undefined;
    const Grab = (): null => {
      mutation = useNameViolationDriver();
      return null;
    };
    renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <Grab />
      </QueryClientProvider>,
    );
    await mutation?.mutateAsync({ id: FINE.id, body: { driverEmployeeId: E1, version: 3 } });
    const board = qc
      .getQueryCache()
      .find({ queryKey: [...VIOLATIONS, 'list', { kind: 'driver' }] });
    expect(board?.state.isInvalidated).toBe(true);
  });
});

describe('the two refusals are said in words', () => {
  it('reads a 409 as «named already»', () => {
    const conflict = new ApiError(ErrorCodes.STALE_DOCUMENT, 'stale', 409);
    expect(nameDriverRefusal(conflict)).toBe('alreadyNamed');
  });

  it('reads the 400 that names DRIVER_OUTSIDE_BRANCH as «outside the branch»', () => {
    const outside = new ApiError(ErrorCodes.VALIDATION_FAILED, 'invalid', 400, [
      { field: 'driverEmployeeId', code: FLEET_VIOLATION_DRIVER_OUTSIDE_BRANCH, message: 'x' },
    ]);
    expect(nameDriverRefusal(outside)).toBe('outsideBranch');
  });

  it('leaves any other failure to the toast', () => {
    expect(nameDriverRefusal(new ApiError(ErrorCodes.VALIDATION_FAILED, 'x', 400))).toBeNull();
    expect(nameDriverRefusal(new Error('network'))).toBeNull();
  });

  it('draws «named already» and shuts «تأكيد»', () => {
    const markup = view({ step: 'confirm', picked: E1, refusal: 'alreadyNamed' });
    expect(markup).toContain('data-name-driver-refused="alreadyNamed"');
    expect(markup).toContain(t('fleet.violations.nameDriver.alreadyNamed'));
    expect(tagOf(markup, 'data-name-driver-confirm')).toContain('disabled=""');
  });

  it('draws «outside the branch» over the list, to pick again', () => {
    const markup = view({ step: 'choose', refusal: 'outsideBranch' });
    expect(markup).toContain('data-name-driver-refused="outsideBranch"');
    expect(markup).toContain(t('fleet.violations.nameDriver.outsideBranch'));
    expect(markup).toContain('name-driver-select');
  });

  it('says when the list could not be read', () => {
    const markup = view({ choices: [], loadError: 'تعذر التحميل' });
    expect(markup).toContain('data-name-driver-load-failed="true"');
  });
});
