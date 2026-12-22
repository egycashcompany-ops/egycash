// «السيارات» and «السائقين» for a branch user (owner, 2026-12-22):
// «عاوز ميعرفش يعدل على اى حاجه فى شاشة السيارات و يقدر يرفع صورة رخصه بس لسواق او يعدل تاريخ
// انتهاء الرخصه» — «الكلام دا على اى حد مفتوحله فرع او اتنين بس مش مهندسين او الشركة كلها».
//
// What this file defends:
//   1. THE SERVER DECIDES. A holder below organization scope asks `GET /fleet/edit-rights`; an
//      organization-wide holder never asks; while the answer is on its way, nothing is offered.
//   2. «السيارات», restricted: no add, pen, status, bin, licence upload, replace or delete — on the
//      list, the licence cell, the preview and the profile. Unrestricted: today's screen.
//   3. «السائقين», restricted: only the licence-date pen and the licence-picture upload or replace,
//      on his own branch's drivers, with a file or without. No full pen, no enrol, no bin.
//   4. THE DATE DIALOG holds one date; an empty or out-of-window date is named, not sent; what is
//      sent is the day and the file's version (`null`: no file).
//   5. A REPLACE IS CONFIRMED; an upload with no picture on file is not. There is no delete.
//   6. «إعدادات الحركة» draws the full-edit branch with its own hint, and the default-branch hint
//      under its own field only.
//
// Actors carry ONLY the keys under test. The suite has no DOM: markup is drawn statically, and a
// dialog's steps are drawn on their own (`DriverLicenseExpiryDialogView`).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  FLEET_FULL_EDIT_KEYS,
  FleetSettingKeys,
  LICENCE_EXPIRY_FIRST_DAY,
  licenceExpiryLastDay,
  type FleetDriverProfileDto,
  type FleetEditRightsDto,
  type FleetFullEditKey,
  type FleetVehicleDto,
  type Locale,
  type MeDto,
} from '@ecms/contracts';
import { localeSlice } from '../../store/localeSlice';
import { authSlice } from '../../store/authSlice';
import { translate } from '../../platform/localization/i18n';
import { detailKey, listKey } from '../../shared/lib/query-keys';

// Dialogs portal into `document.body`, which this suite has no DOM for.
(globalThis as Record<string, unknown>).document ??= { body: {} };
vi.mock('react-dom', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-dom');
  return { ...actual, createPortal: (node: unknown) => node };
});
vi.mock('../../shared/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  get: vi.fn(() => new Promise(() => undefined)),
  patch: vi.fn(() => Promise.resolve({})),
  upload: vi.fn(() => Promise.resolve({})),
}));
const { patch, upload } = await import('../../shared/lib/api-client');
const { asksEditRights, fullEditOf, licenceActionBranches } = await import('./lib/fleet-full-edit');
const { setDriverLicenseExpiry, uploadDriverLicenceImageByEmployee } =
  await import('./api/fleet-api');
const { useSetDriverLicenseExpiry, useUploadDriverLicenceImageByEmployee } =
  await import('./api/fleet-queries');
const { VehiclesListPage } = await import('./pages/VehiclesListPage');
const { VehicleDetailPage } = await import('./pages/VehicleDetailPage');
const { DriversListPage } = await import('./pages/DriversListPage');
const { DriverProfilePage } = await import('./pages/DriverProfilePage');
const { FleetSettingsPage } = await import('./pages/FleetSettingsPage');
const { LicenseImagePreviewDialog, VehicleLicenseImageCell } =
  await import('./components/VehicleLicenseImage');
const { DriverLicenceImageNarrow, DriverLicenceReplaceDialog, DriverLicenseImagePreviewDialog } =
  await import('./components/DriverLicenseImage');
const {
  DriverLicenseExpiryDialog,
  DriverLicenseExpiryDialogView,
  licenceExpiryBody,
  licenceExpiryProblem,
  licenceExpiryStart,
} = await import('./components/DriverLicenseExpiryDialog');

const HERE = dirname(fileURLToPath(import.meta.url));
const source = (rel: string): string =>
  readFileSync(join(HERE, rel), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//gu, '')
    .replace(/^\s*\/\/.*$/gmu, '');
const t = (key: string, vars?: Record<string, string>): string => translate('ar', key, vars);

// ── Fixtures (invented) ─────────────────────────────────────────────────────────────────────────

const B1 = '650000000000000000000b01';
const B2 = '650000000000000000000b02';
const E1 = '650000000000000000000e01';
const E2 = '650000000000000000000e02';
const E3 = '650000000000000000000e03';
const USER = 'u-branch';

type Scope = 'organization' | 'branch' | 'department';

const me = (grants: Record<string, Scope>, branchIds: string[] = []): MeDto =>
  ({ id: USER, branchId: B1, branchIds, permissions: grants }) as unknown as MeDto;

/** The server's answer, every full-edit key the same. */
const rights = (full: boolean): FleetEditRightsDto => ({
  full: Object.fromEntries(FLEET_FULL_EDIT_KEYS.map((key) => [key, full])) as Record<
    FleetFullEditKey,
    boolean
  >,
});
const EDIT_RIGHTS_KEY = ['fleet', 'editRights', USER] as const;

const page = <T,>(items: T[]) => ({
  items,
  meta: { page: 1, pageSize: 25, totalItems: items.length, totalPages: 1 },
});

const PICTURE = {
  fileId: 'f-1',
  fileName: 'licence.jpg',
  mime: 'image/jpeg',
  size: 1024,
  uploadedAt: '2026-02-01T00:00:00.000Z',
};

const car = (overrides: Partial<FleetVehicleDto> = {}): FleetVehicleDto => ({
  id: 'v-1',
  code: '901',
  typeId: 'ty-1',
  plateNumber: 'TEST 901',
  chassisNumber: 'TEST-CH-901',
  motorNumber: 'TEST-MO-901',
  joinedAt: '2024-01-01T00:00:00.000Z',
  licenseExpiresAt: '2027-01-01T00:00:00.000Z',
  licenseClassId: null,
  operationId: null,
  insuranceCompanyId: null,
  branchId: B1,
  departmentId: null,
  radio: { issi: null, motorolaSn: null },
  status: 'active',
  statusReason: null,
  licenseImage: null,
  inWorkshop: false,
  version: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const profile = (overrides: Partial<FleetDriverProfileDto> = {}): FleetDriverProfileDto => ({
  id: 'd-1',
  employeeId: E1,
  licenseNumber: 'TEST-DL-1',
  licenseExpiresAt: '2027-05-01T00:00:00.000Z',
  jobId: null,
  specializationId: null,
  licenseTypeId: null,
  specialization: null,
  area: null,
  isActive: true,
  licenseImage: null,
  version: 4,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

/** E1: a file with a picture (B1). E2: no file yet (B1). E3: a file, no picture (B2). */
const DRIVER_ROWS = [
  { employeeId: E1, profile: profile({ licenseImage: PICTURE }) },
  { employeeId: E2, profile: null },
  { employeeId: E3, profile: profile({ id: 'd-3', employeeId: E3 }) },
];

const person = (employeeId: string, code: string, fullNameAr: string, branchId: string) => ({
  employeeId,
  code,
  fullNameAr,
  status: 'active' as const,
  branchId,
  address: null,
  governorate: null,
  phone: '01000000001',
  hiredAt: null,
});
const PEOPLE = [
  person(E1, '9900011', 'سائق تجريبي أول', B1),
  person(E2, '9900012', 'سائق تجريبي ثان', B1),
  person(E3, '9900013', 'سائق تجريبي ثالث', B2),
];

const BRANCHES = [
  {
    id: B1,
    code: '01',
    name: { ar: 'فرع تجريبي أول', en: 'Test branch one' },
    parentId: null,
    catalogId: null,
  },
  {
    id: B2,
    code: '02',
    name: { ar: 'فرع تجريبي ثان', en: 'Test branch two' },
    parentId: null,
    catalogId: null,
  },
];

/** A client seeded with the rows the two boards read; `served` is the edit-rights answer. */
const client = (served?: FleetEditRightsDto): QueryClient => {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } },
  });
  qc.setQueryData(['organization', 'branches', 'options'], BRANCHES);
  qc.setQueryData(['organization', 'branches', 'options', 'withInactive'], BRANCHES);
  qc.setQueryData(['fleet', 'people'], PEOPLE);
  qc.setQueryData(
    listKey('fleet', 'vehicles', {
      page: 1,
      pageSize: 25,
      sortBy: 'code',
      sortDir: 'asc',
      sort: 'code:asc',
    }),
    page([car(), car({ id: 'v-2', code: '902', licenseImage: PICTURE })]),
  );
  qc.setQueryData(
    listKey('fleet', 'drivers', {
      page: 1,
      pageSize: 25,
      sortBy: 'employeeCode',
      sortDir: 'asc',
      sort: 'employeeCode:asc',
    }),
    page(DRIVER_ROWS),
  );
  qc.setQueryData(detailKey('fleet', 'vehicles', 'v-2'), car({ id: 'v-2', licenseImage: PICTURE }));
  qc.setQueryData(detailKey('fleet', 'drivers', 'd-1'), DRIVER_ROWS[0]?.profile);
  if (served !== undefined) qc.setQueryData(EDIT_RIGHTS_KEY, served);
  return qc;
};

const draw = (
  reader: MeDto,
  element: JSX.Element,
  {
    qc = client(),
    route = '/',
    pattern = '*',
  }: { qc?: QueryClient; route?: string; pattern?: string } = {},
): string => {
  const store = configureStore({
    reducer: { locale: localeSlice.reducer, auth: authSlice.reducer },
    preloadedState: {
      locale: { locale: 'ar' as Locale, dir: 'rtl' as const },
      auth: { me: reader, status: 'signedIn' as const },
    },
  });
  return renderToStaticMarkup(
    <Provider store={store}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[route]}>
          <Routes>
            <Route path={pattern} element={element} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
};

/** The table body alone — a filter's or a heading's words must not satisfy a claim about a row. */
const tbody = (markup: string): string =>
  markup.slice(markup.indexOf('<tbody'), markup.indexOf('</tbody>'));

const CAR_KEYS = [
  'fleetVehicle.create',
  'fleetVehicle.edit',
  'fleetVehicle.changeStatus',
  'fleetVehicle.delete',
];
const carWriter = (scope: Scope, branchIds: string[] = []): MeDto =>
  me(
    Object.fromEntries([['fleetVehicle.view', scope], ...CAR_KEYS.map((key) => [key, scope])]),
    branchIds,
  );

/** Every write the cars list offers — the add, the row's pen, status and bin, the licence cell's. */
const carWrites = (markup: string): Record<string, boolean> => {
  const rows = tbody(markup);
  return {
    add: markup.includes('data-vehicle-add="true"'),
    edit: rows.includes(`aria-label="${t('fleet.vehicles.edit')}"`),
    status: rows.includes(`aria-label="${t('fleet.vehicles.changeStatus')}"`),
    delete: rows.includes(`aria-label="${t('common.delete')}"`),
    upload: rows.includes('data-vehicle-license-upload='),
    replace: rows.includes('data-vehicle-license-replace='),
    removeScan: rows.includes('data-vehicle-license-delete='),
  };
};
const NONE = {
  add: false,
  edit: false,
  status: false,
  delete: false,
  upload: false,
  replace: false,
  removeScan: false,
};
const ALL = {
  add: true,
  edit: true,
  status: true,
  delete: true,
  upload: true,
  replace: true,
  removeScan: true,
};

// ── 1. The server decides ───────────────────────────────────────────────────────────────────────

describe('the server decides who edits in full', () => {
  it('asks only a holder of a full-edit key below organization scope', () => {
    expect(asksEditRights(me({ 'fleetVehicle.edit': 'organization' }))).toBe(false);
    expect(asksEditRights(me({ 'fleetVehicle.edit': 'branch' }))).toBe(true);
    expect(asksEditRights(me({ 'fleetDriver.manage': 'department' }))).toBe(true);
    // A narrow-key holder alone holds no full-edit key: the route would refuse him.
    expect(asksEditRights(me({ 'fleetDriver.editLicenseExpiry': 'branch' }))).toBe(false);
    expect(asksEditRights(null)).toBe(false);
  });

  it('reads not held as no, organization as yes, and below it the server’s answer', () => {
    const branch = me({ 'fleetVehicle.edit': 'branch' });
    expect(fullEditOf(branch, 'fleetVehicle.delete', rights(true))).toBe(false);
    expect(
      fullEditOf(me({ 'fleetVehicle.edit': 'organization' }), 'fleetVehicle.edit', undefined),
    ).toBe(true);
    expect(fullEditOf(branch, 'fleetVehicle.edit', undefined), 'still asked').toBeUndefined();
    expect(fullEditOf(branch, 'fleetVehicle.edit', rights(false))).toBe(false);
    expect(fullEditOf(branch, 'fleetVehicle.edit', rights(true))).toBe(true);
  });

  it('never asks an organization-wide writer, and asks a branch writer once, by his account', () => {
    const asked = (reader: MeDto): unknown => {
      const qc = client();
      draw(reader, <VehiclesListPage />, { qc });
      const query = qc.getQueryCache().find({ queryKey: EDIT_RIGHTS_KEY });
      return (query?.options as { enabled?: unknown } | undefined)?.enabled;
    };
    expect(asked(carWriter('organization'))).toBe(false);
    expect(asked(carWriter('branch'))).toBe(true);
  });

  it('offers a narrow action only off a full writer, inside the server’s own reach', () => {
    const manage = me({ 'fleetDriver.view': 'branch', 'fleetDriver.manage': 'branch' });
    expect(licenceActionBranches(manage, 'fleetDriver.editLicenseExpiry', true)).toEqual([]);
    expect(licenceActionBranches(manage, 'fleetDriver.editLicenseExpiry', undefined)).toEqual([]);
    expect(licenceActionBranches(manage, 'fleetDriver.editLicenseExpiry', false)).toEqual([B1]);
    const dateOnly = me({
      'fleetDriver.view': 'branch',
      'fleetDriver.editLicenseExpiry': 'branch',
    });
    expect(licenceActionBranches(dateOnly, 'fleetDriver.editLicenseExpiry', false)).toEqual([B1]);
    expect(licenceActionBranches(dateOnly, 'fleetDriver.uploadLicenseImage', false)).toEqual([]);
    // Without `manage`, the narrow key is cut to the reader's view reach, as the server cuts it.
    const noView = me({ 'fleetDriver.editLicenseExpiry': 'branch' });
    expect(licenceActionBranches(noView, 'fleetDriver.editLicenseExpiry', false)).toEqual([]);
    const wide = me({
      'fleetDriver.view': 'branch',
      'fleetDriver.uploadLicenseImage': 'organization',
    });
    expect(licenceActionBranches(wide, 'fleetDriver.uploadLicenseImage', false)).toEqual([B1]);
    // `manage` at his branch does not lift the narrow key's cut: a company-wide date key with the
    // view at his branch reaches his branch, never every branch.
    const mixed = me({
      'fleetDriver.view': 'branch',
      'fleetDriver.manage': 'branch',
      'fleetDriver.editLicenseExpiry': 'organization',
    });
    expect(licenceActionBranches(mixed, 'fleetDriver.editLicenseExpiry', false)).toEqual([B1]);
    // Company-wide `manage` (a full writer elsewhere would not reach here) reaches every branch,
    // and the command bar narrows the whole to its branch.
    const wideManage = me({ 'fleetDriver.manage': 'organization' });
    expect(licenceActionBranches(wideManage, 'fleetDriver.editLicenseExpiry', false)).toBeNull();
    expect(
      licenceActionBranches(wideManage, 'fleetDriver.editLicenseExpiry', false, 'branch-two'),
    ).toEqual(['branch-two']);
  });
});

// ── 2. «السيارات» ───────────────────────────────────────────────────────────────────────────────

describe('«السيارات»: a restricted writer sees the cars and edits none', () => {
  it('the list: no add, pen, status, bin, upload, replace or scan delete', () => {
    expect(
      carWrites(draw(carWriter('branch'), <VehiclesListPage />, { qc: client(rights(false)) })),
    ).toEqual(NONE);
    // A department copy in a branch that is not the full-edit one is a restricted writer too.
    expect(
      carWrites(
        draw(carWriter('department', [B1]), <VehiclesListPage />, { qc: client(rights(false)) }),
      ),
    ).toEqual(NONE);
  });

  it('keeps what reads: the eye, the printer, the scan’s eye — and no error is drawn', () => {
    const markup = draw(carWriter('branch'), <VehiclesListPage />, { qc: client(rights(false)) });
    const rows = tbody(markup);
    expect(rows).toContain(`aria-label="${t('fleet.vehicles.view')}"`);
    expect(rows).toContain(`aria-label="${t('fleet.vehicles.print.action')}"`);
    expect(rows).toContain(`aria-label="${t('fleet.vehicles.licenseImage.view')}"`);
    expect(markup).not.toContain('role="alert"');
  });

  it('shows nothing to write while the server’s answer is on its way', () => {
    expect(carWrites(draw(carWriter('branch'), <VehiclesListPage />))).toEqual(NONE);
  });

  it('unrestricted: an organization-wide writer, and a branch writer the server calls full, see today’s list', () => {
    expect(carWrites(draw(carWriter('organization'), <VehiclesListPage />))).toEqual(ALL);
    expect(
      carWrites(draw(carWriter('branch'), <VehiclesListPage />, { qc: client(rights(true)) })),
    ).toEqual(ALL);
    // The full-edit branch plus another one: full on all his branches («كل فروعه»), by the answer.
    expect(
      carWrites(
        draw(carWriter('branch', [B1, B2]), <VehiclesListPage />, { qc: client(rights(true)) }),
      ),
    ).toEqual(ALL);
  });

  it('the licence cell, alone: the eye and the printer for a restricted writer, today’s cell for a full one', () => {
    const cell = (reader: MeDto, served?: FleetEditRightsDto): string =>
      draw(
        reader,
        <VehicleLicenseImageCell
          vehicle={car({ licenseImage: PICTURE })}
          onPreview={() => undefined}
          onPrint={() => undefined}
        />,
        { qc: client(served) },
      );
    const narrow = cell(carWriter('branch'), rights(false));
    expect(narrow).toContain('data-vehicle-license-print=');
    expect(narrow).not.toContain('data-vehicle-license-replace=');
    expect(narrow).not.toContain('data-vehicle-license-delete=');
    const full = cell(carWriter('branch'), rights(true));
    expect(full).toContain('data-vehicle-license-replace=');
    expect(full).toContain('data-vehicle-license-delete=');
  });

  it('the preview offers no «حذف الصورة» to a restricted writer', () => {
    const preview = (served: FleetEditRightsDto): string =>
      draw(
        carWriter('branch'),
        <LicenseImagePreviewDialog
          open
          onClose={() => undefined}
          vehicle={car({ licenseImage: PICTURE })}
          typeName=""
        />,
        { qc: client(served) },
      );
    expect(preview(rights(false))).not.toContain(t('fleet.vehicles.licenseImage.delete'));
    expect(preview(rights(true))).toContain(t('fleet.vehicles.licenseImage.delete'));
  });

  it('the profile: no «تغيير الحالة» and no «تعديل» for a restricted writer', () => {
    const profilePage = (reader: MeDto, served?: FleetEditRightsDto): string =>
      draw(reader, <VehicleDetailPage />, {
        qc: client(served),
        route: '/fleet/vehicles/v-2',
        pattern: '/fleet/vehicles/:id',
      });
    const narrow = profilePage(carWriter('branch'), rights(false));
    expect(narrow, 'the profile is drawn').toContain('data-vehicle-print="true"');
    expect(narrow).not.toContain('data-vehicle-change-status');
    expect(narrow).not.toContain('data-vehicle-edit');
    const full = profilePage(carWriter('organization'));
    expect(full).toContain('data-vehicle-change-status="true"');
    expect(full).toContain('data-vehicle-edit="true"');
  });
});

// ── 3. «السائقين» ───────────────────────────────────────────────────────────────────────────────

/** Every action the drivers list offers on a row, by the row's employee. */
const driverActions = (markup: string, employeeId: string) => {
  const rows = tbody(markup);
  return {
    datePen: rows.includes(`data-driver-licence-expiry="${employeeId}"`),
    narrowUpload: rows.includes(`data-driver-licence-narrow-upload="${employeeId}"`),
    narrowReplace: rows.includes(`data-driver-licence-narrow-replace="${employeeId}"`),
    enrol: rows.includes(`data-driver-enrol="${employeeId}"`),
  };
};
const fullPen = (markup: string): boolean =>
  tbody(markup).includes(`aria-label="${t('fleet.drivers.edit')}"`) ||
  tbody(markup).includes(`aria-label="${t('fleet.drivers.record')}"`);
const scanDelete = (markup: string): boolean =>
  tbody(markup).includes(`aria-label="${t('fleet.drivers.licenseImage.delete')}"`);
const fullReplace = (markup: string): boolean =>
  tbody(markup).includes('data-driver-license-replace=');

const manageHolder = (scope: Scope = 'branch'): MeDto =>
  me({ 'fleetDriver.view': scope, 'fleetDriver.manage': scope });

describe('«السائقين»: a restricted writer changes the licence date and picture, and nothing else', () => {
  const markup = draw(manageHolder(), <DriversListPage />, { qc: client(rights(false)) });

  it('offers no full pen, no enrol and no bin', () => {
    expect(tbody(markup), 'the rows are drawn').toContain('سائق تجريبي أول');
    expect(fullPen(markup)).toBe(false);
    expect(driverActions(markup, E2).enrol).toBe(false);
    expect(scanDelete(markup)).toBe(false);
    expect(fullReplace(markup)).toBe(false);
  });

  it('offers the date pen and the picture on his branch’s drivers — with a file and without', () => {
    expect(driverActions(markup, E1)).toMatchObject({
      datePen: true,
      narrowReplace: true,
      narrowUpload: false,
    });
    expect(driverActions(markup, E2)).toMatchObject({
      datePen: true,
      narrowUpload: true,
      narrowReplace: false,
    });
  });

  it('offers neither on a driver of another branch, where the server would answer 404', () => {
    expect(driverActions(markup, E3)).toMatchObject({
      datePen: false,
      narrowUpload: false,
      narrowReplace: false,
    });
  });

  it('draws the pen in today’s look, titled for the date alone', () => {
    const rows = tbody(markup);
    const at = rows.indexOf(`data-driver-licence-expiry="${E1}"`);
    const tag = rows.slice(rows.lastIndexOf('<button', at), rows.indexOf('>', at) + 1);
    expect(tag).toContain(`title="${t('fleet.drivers.licenseExpiry.edit')}"`);
    expect(t('fleet.drivers.licenseExpiry.edit')).toBe('تعديل تاريخ انتهاء الرخصة');
  });

  it('the narrow keys alone: the date key draws the pen only, the picture key the picture only', () => {
    const dateOnly = draw(
      me({ 'fleetDriver.view': 'branch', 'fleetDriver.editLicenseExpiry': 'branch' }),
      <DriversListPage />,
    );
    expect(driverActions(dateOnly, E1)).toMatchObject({ datePen: true, narrowReplace: false });
    expect(driverActions(dateOnly, E2)).toMatchObject({ datePen: true, narrowUpload: false });
    const pictureOnly = draw(
      me({ 'fleetDriver.view': 'branch', 'fleetDriver.uploadLicenseImage': 'branch' }),
      <DriversListPage />,
    );
    expect(driverActions(pictureOnly, E1)).toMatchObject({ datePen: false, narrowReplace: true });
    expect(driverActions(pictureOnly, E2)).toMatchObject({ datePen: false, narrowUpload: true });
    for (const page of [dateOnly, pictureOnly]) {
      expect(fullPen(page)).toBe(false);
      expect(scanDelete(page)).toBe(false);
    }
  });

  it('a reader of neither key sees today’s reader screen: the eye, or «—»', () => {
    const reader = draw(me({ 'fleetDriver.view': 'branch' }), <DriversListPage />);
    for (const id of [E1, E2, E3]) {
      expect(driverActions(reader, id)).toMatchObject({
        datePen: false,
        narrowUpload: false,
        narrowReplace: false,
        enrol: false,
      });
    }
    expect(tbody(reader)).toContain(`data-driver-license-view="d-1"`);
  });

  it('shows neither set while the server’s answer is on its way', () => {
    const loading = draw(manageHolder(), <DriversListPage />);
    expect(fullPen(loading)).toBe(false);
    for (const id of [E1, E2]) {
      expect(driverActions(loading, id)).toMatchObject({
        datePen: false,
        narrowUpload: false,
        narrowReplace: false,
        enrol: false,
      });
    }
  });

  it('the profile page offers no «تعديل» to a restricted writer', () => {
    const drawProfile = (reader: MeDto, served?: FleetEditRightsDto): string =>
      draw(reader, <DriverProfilePage />, {
        qc: client(served),
        route: '/fleet/drivers/d-1',
        pattern: '/fleet/drivers/:id',
      });
    expect(drawProfile(manageHolder(), rights(false))).not.toContain('data-driver-edit');
    expect(drawProfile(manageHolder(), rights(true))).toContain('data-driver-edit="true"');
    expect(drawProfile(manageHolder('organization'))).toContain('data-driver-edit="true"');
  });

  it('the preview offers no «حذف الصورة» to a restricted writer', () => {
    const preview = (served: FleetEditRightsDto): string =>
      draw(
        manageHolder(),
        <DriverLicenseImagePreviewDialog
          open
          onClose={() => undefined}
          driver={DRIVER_ROWS[0]?.profile ?? null}
        />,
        { qc: client(served) },
      );
    expect(preview(rights(false))).not.toContain(t('fleet.drivers.licenseImage.delete'));
    expect(preview(rights(true))).toContain(t('fleet.drivers.licenseImage.delete'));
  });
});

describe('«السائقين»: a full writer keeps today’s screen', () => {
  it.each([
    ['organization-wide', manageHolder('organization'), undefined],
    ['the server calls him full', manageHolder('branch'), rights(true)],
  ] as const)(
    '%s: the full pen, the enrol label, replace and the bin — and no narrow control',
    (_, reader, served) => {
      const markup = draw(reader, <DriversListPage />, { qc: client(served) });
      expect(fullPen(markup)).toBe(true);
      expect(driverActions(markup, E2).enrol).toBe(true);
      expect(fullReplace(markup)).toBe(true);
      expect(scanDelete(markup)).toBe(true);
      for (const id of [E1, E2, E3]) {
        expect(driverActions(markup, id)).toMatchObject({
          datePen: false,
          narrowUpload: false,
          narrowReplace: false,
        });
      }
    },
  );
});

// ── 4. The date dialog ──────────────────────────────────────────────────────────────────────────

describe('the licence-date dialog holds one date, never empty, inside its window', () => {
  const NOW = new Date('2026-12-22T10:00:00.000Z');
  type ViewProps = Parameters<typeof DriverLicenseExpiryDialogView>[0];
  const noop = (): void => undefined;
  const view = (over: Partial<ViewProps> = {}): string =>
    draw(
      me({ 'fleetDriver.view': 'branch', 'fleetDriver.editLicenseExpiry': 'branch' }),
      <DriverLicenseExpiryDialogView
        open
        name="سائق تجريبي أول"
        day="2027-05-01"
        onDay={noop}
        problem={null}
        missing={[]}
        attempt={0}
        marked={false}
        busy={false}
        required={{ guard: (save) => () => void save() }}
        onSubmit={noop}
        onClose={noop}
        now={NOW}
        {...over}
      />,
    );

  it('is one date box, titled «تاريخ انتهاء الرخصة», naming the driver, inside the window', () => {
    const markup = view();
    expect(markup).toContain('data-driver-licence-expiry-form="true"');
    expect(markup).toContain(t('fleet.drivers.licenseExpiry.title'));
    expect(markup).toContain(
      t('fleet.drivers.licenseExpiry.subtitle', { name: 'سائق تجريبي أول' }),
    );
    expect(markup.match(/<input/gu)?.length, 'one box').toBe(1);
    expect(markup).toContain('type="date"');
    expect(markup).toContain(`min="${LICENCE_EXPIRY_FIRST_DAY}"`);
    expect(markup).toContain(`max="${licenceExpiryLastDay(NOW)}"`);
    expect(markup).toContain('value="2027-05-01"');
    // The window in words, Latin digits.
    expect(markup).toContain(
      t('fleet.drivers.licenseExpiry.window', { first: '2000/01/01', last: '2046/12/22' }),
    );
  });

  it('names an empty date after a press, in formal Arabic, and marks its box', () => {
    const markup = view({
      day: '',
      problem: 'missing',
      marked: true,
      attempt: 1,
      missing: [
        { key: 'licenseExpiresAt', label: t('fleet.drivers.fields.licenseExpiresAt'), ok: false },
      ],
    });
    expect(markup).toContain('data-missing-fields="true"');
    expect(markup).toContain(t('common.validation.notSaved'));
    expect(markup).toContain(t('common.validation.required'));
  });

  it('says the window when a whole day lies outside it', () => {
    const markup = view({ day: '1999-12-31', problem: 'outOfWindow', marked: true, attempt: 1 });
    expect(markup).toContain(
      t('fleet.drivers.licenseExpiry.outOfWindow', { first: '2000/01/01', last: '2046/12/22' }),
    );
    expect(t('fleet.drivers.licenseExpiry.outOfWindow', { first: 'x', last: 'y' })).toBe(
      'أدخل تاريخًا من x حتى y.',
    );
  });

  it('judges the day: empty, outside the window, or fine — both ends included', () => {
    expect(licenceExpiryProblem('', NOW)).toBe('missing');
    expect(licenceExpiryProblem('1999-12-31', NOW)).toBe('outOfWindow');
    expect(licenceExpiryProblem('2000-01-01', NOW)).toBeNull();
    expect(licenceExpiryProblem('2046-12-22', NOW)).toBeNull();
    expect(licenceExpiryProblem('2046-12-23', NOW)).toBe('outOfWindow');
    expect(licenceExpiryProblem('2027-13-01x', NOW)).toBe('outOfWindow');
  });

  it('sends the day and the file’s version — `null` for a driver with no file', () => {
    expect(licenceExpiryBody('2027-06-30', profile({ version: 4 }))).toEqual({
      licenseExpiresAt: '2027-06-30',
      version: 4,
    });
    expect(licenceExpiryBody('2027-06-30', null)).toEqual({
      licenseExpiresAt: '2027-06-30',
      version: null,
    });
    expect(licenceExpiryStart(profile())).toBe('2027-05-01');
    expect(licenceExpiryStart(null)).toBe('');
  });

  it('opens on the file’s date, and on an empty box for a driver with no file', () => {
    const open = (p: FleetDriverProfileDto | null): string =>
      draw(
        me({ 'fleetDriver.view': 'branch', 'fleetDriver.editLicenseExpiry': 'branch' }),
        <DriverLicenseExpiryDialog open onClose={noop} employeeId={E1} profile={p} />,
      );
    expect(open(profile())).toContain('value="2027-05-01"');
    expect(open(null)).toContain('value=""');
    expect(open(null), 'nothing red before a press').not.toContain('data-missing-fields');
  });

  it('PATCHes /fleet/drivers/employee/:employeeId/license-expiry with that body', async () => {
    await setDriverLicenseExpiry(E2, { licenseExpiresAt: '2027-06-30', version: null });
    expect(patch).toHaveBeenCalledWith(`/fleet/drivers/employee/${E2}/license-expiry`, {
      licenseExpiresAt: '2027-06-30',
      version: null,
    });
  });

  it('reads the list again and keeps the profile it answers with', async () => {
    const saved = profile({
      employeeId: E2,
      id: 'd-2',
      version: 0,
      licenseExpiresAt: '2027-06-30T00:00:00.000Z',
    });
    vi.mocked(patch).mockResolvedValueOnce(saved);
    const qc = client();
    let mutation: ReturnType<typeof useSetDriverLicenseExpiry> | undefined;
    const Grab = (): null => {
      mutation = useSetDriverLicenseExpiry();
      return null;
    };
    renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <Grab />
      </QueryClientProvider>,
    );
    await mutation?.mutateAsync({
      employeeId: E2,
      body: { licenseExpiresAt: '2027-06-30', version: null },
    });
    expect(qc.getQueryData(detailKey('fleet', 'drivers', 'd-2'))).toEqual(saved);
    const list = qc.getQueryCache().findAll({ queryKey: ['fleet', 'drivers', 'list'] });
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((query) => query.state.isInvalidated)).toBe(true);
  });
});

// ── 5. The picture: upload, replace after a question, never delete ──────────────────────────────

describe('the licence picture: upload, replace after a question, and no delete', () => {
  const picker = me({ 'fleetDriver.view': 'branch', 'fleetDriver.uploadLicenseImage': 'branch' });
  const narrow = (driver: FleetDriverProfileDto | null, employeeId = E1): string =>
    draw(
      picker,
      <DriverLicenceImageNarrow
        employeeId={employeeId}
        driver={driver}
        reach={[B1]}
        onPreview={() => undefined}
      />,
    );

  it('a driver with no picture — or no file — gets the upload box', () => {
    expect(narrow(null, E2)).toContain(`data-driver-licence-narrow-upload="${E2}"`);
    expect(narrow(profile())).toContain(`data-driver-licence-narrow-upload="${E1}"`);
  });

  it('a picture on file gets the eye and replace — and never a bin', () => {
    const markup = narrow(profile({ licenseImage: PICTURE }));
    expect(markup).toContain('data-driver-license-view="d-1"');
    expect(markup).toContain(`data-driver-licence-narrow-replace="${E1}"`);
    expect(markup).not.toContain(t('fleet.drivers.licenseImage.delete'));
    expect(markup).not.toContain(t('fleet.drivers.licenseImage.deleteTitle'));
  });

  it('outside the reach: the reader’s view — «—», or the eye alone', () => {
    const outside = (driver: FleetDriverProfileDto | null): string =>
      draw(
        picker,
        <DriverLicenceImageNarrow
          employeeId={E3}
          driver={driver}
          reach={[B1]}
          onPreview={() => undefined}
        />,
      );
    expect(outside(null)).toBe('<span class="text-slate-400">—</span>');
    const eye = outside(profile({ id: 'd-3', employeeId: E3, licenseImage: PICTURE }));
    expect(eye).toContain('data-driver-license-view="d-3"');
    expect(eye).not.toContain('data-driver-licence-narrow');
  });

  it('asks before a replace — an upload with nothing on file goes at once', () => {
    const code = source('components/DriverLicenseImage.tsx');
    const at = code.indexOf('export const DriverLicenceImageNarrow');
    const body = code.slice(at, code.indexOf('export const DriverLicenseImageField'));
    expect(body).toMatch(
      /if \(driver\?\.licenseImage == null\) void send\(file\);\s*else setHeld\(file\);/u,
    );
    expect(body).toContain('if (held !== null) void send(held);');
    // It sends the file it read, so a picture put there since answers 409, never a silent replace.
    expect(body).toContain(
      'upload.mutateAsync({ employeeId, file, version: driver?.version ?? null })',
    );
    expect(body, 'no delete of any kind').not.toMatch(
      /useDeleteDriverLicenseImage|Trash2Icon|actionTone\('delete'\)/u,
    );
  });

  it('the question names the file, and offers «استبدال» and «إلغاء»', () => {
    const markup = draw(
      picker,
      <DriverLicenceReplaceDialog
        open
        fileName="new-licence.jpg"
        busy={false}
        onConfirm={() => undefined}
        onCancel={() => undefined}
      />,
    );
    expect(markup).toContain(t('fleet.drivers.licenseImage.replaceTitle'));
    expect(markup).toContain(
      t('fleet.drivers.licenseImage.replaceBody', { name: 'new-licence.jpg' }),
    );
    expect(markup).toContain('data-driver-licence-replace-confirm="true"');
    expect(markup).toContain(t('fleet.drivers.licenseImage.replaceConfirm'));
    expect(markup).toContain(t('common.cancel'));
  });

  it('POSTs the picture to /fleet/drivers/employee/:employeeId/license-image, with the version read', async () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'new-licence.jpg', { type: 'image/jpeg' });
    await uploadDriverLicenceImageByEmployee(E2, file, 4);
    expect(upload).toHaveBeenCalledWith(
      `/fleet/drivers/employee/${E2}/license-image`,
      expect.any(FormData),
    );
    const form = vi.mocked(upload).mock.calls.at(-1)?.[1] as FormData;
    expect((form.get('file') as File).name).toBe('new-licence.jpg');
    expect(form.get('version')).toBe('4');
    // A driver with no file: the field is sent empty.
    await uploadDriverLicenceImageByEmployee(E2, file, null);
    expect((vi.mocked(upload).mock.calls.at(-1)?.[1] as FormData).get('version')).toBe('');
  });

  it('the upload hook keeps the profile it answers with', async () => {
    const saved = profile({ employeeId: E2, id: 'd-2', licenseImage: PICTURE });
    vi.mocked(upload).mockResolvedValueOnce(saved);
    const qc = client();
    let mutation: ReturnType<typeof useUploadDriverLicenceImageByEmployee> | undefined;
    const Grab = (): null => {
      mutation = useUploadDriverLicenceImageByEmployee();
      return null;
    };
    renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <Grab />
      </QueryClientProvider>,
    );
    await mutation?.mutateAsync({
      employeeId: E2,
      file: new File([], 'x.jpg', { type: 'image/jpeg' }),
      version: null,
    });
    expect(qc.getQueryData(detailKey('fleet', 'drivers', 'd-2'))).toEqual(saved);
  });
});

// ── 6. «إعدادات الحركة» ─────────────────────────────────────────────────────────────────────────

describe('«إعدادات الحركة»: the full-edit branch, with its own hint', () => {
  const settings = (scope: 'organization' | 'branch' = 'organization'): string => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(
      ['platform', 'settings', 'me'],
      [
        FleetSettingKeys.DefaultBranchName,
        FleetSettingKeys.FullEditBranchName,
        FleetSettingKeys.ReportPreparedByTitle,
        FleetSettingKeys.ReportPreparedByName,
      ].map((key) => ({ key, value: 'فرع تجريبي أول', resolvedFrom: 'default' })),
    );
    return draw(me({ 'fleetMaintenanceRule.manage': scope }), <FleetSettingsPage />, {
      qc,
    });
  };
  /** From a field's label to the next field's label: what is drawn under that one field. */
  const field = (markup: string, labelKey: string, nextKey: string): string => {
    const at = markup.indexOf(t(labelKey));
    expect(at, `${labelKey} is drawn`).toBeGreaterThan(-1);
    return markup.slice(at, markup.indexOf(t(nextKey), at));
  };

  it('draws «الفرع الذي يعدّل السيارات والسائقين بالكامل» with its own hint', () => {
    const markup = settings();
    expect(t('fleet.settings.keys.fullEditBranchName')).toBe(
      'الفرع الذي يعدّل السيارات والسائقين بالكامل',
    );
    const own = field(
      markup,
      'fleet.settings.keys.fullEditBranchName',
      'fleet.settings.keys.reportPreparedByTitle',
    );
    expect(own).toContain(t('fleet.settings.keys.fullEditBranchNameHint'));
    expect(own).not.toContain(t('fleet.settings.keys.defaultBranchNameHint'));
  });

  it('draws the default-branch hint under its own field only', () => {
    const markup = settings();
    const hint = t('fleet.settings.keys.defaultBranchNameHint');
    expect(markup.split(hint).length - 1, 'once').toBe(1);
    const own = field(
      markup,
      'fleet.settings.keys.defaultBranchName',
      'fleet.settings.keys.fullEditBranchName',
    );
    expect(own).toContain(hint);
    // The signatories carry no hint at all.
    const signatory = field(
      markup,
      'fleet.settings.keys.reportPreparedByTitle',
      'fleet.settings.keys.reportPreparedByName',
    );
    expect(signatory).not.toContain(hint);
    expect(signatory).not.toContain(t('fleet.settings.keys.fullEditBranchNameHint'));
  });

  it('is greyed for a branch holder of the screen’s key, who still edits the other values', () => {
    const fullEdit = (markup: string): string =>
      field(
        markup,
        'fleet.settings.keys.fullEditBranchName',
        'fleet.settings.keys.reportPreparedByTitle',
      );
    const defaultBranch = (markup: string): string =>
      field(
        markup,
        'fleet.settings.keys.defaultBranchName',
        'fleet.settings.keys.fullEditBranchName',
      );
    const branch = settings('branch');
    expect(fullEdit(branch)).toMatch(/<input[^>]*\sdisabled=""/u);
    expect(defaultBranch(branch)).not.toMatch(/<input[^>]*\sdisabled=""/u);
    const company = settings('organization');
    expect(fullEdit(company)).not.toMatch(/<input[^>]*\sdisabled=""/u);
  });

  it('is titled and explained in both languages, and saves through the screen as the others do', () => {
    for (const locale of ['ar', 'en'] as const) {
      for (const key of [
        'fleet.settings.keys.fullEditBranchName',
        'fleet.settings.keys.fullEditBranchNameHint',
        `systemAdmin.settings.keys.${FleetSettingKeys.FullEditBranchName}`,
        `systemAdmin.settings.descriptions.${FleetSettingKeys.FullEditBranchName}`,
      ]) {
        expect(translate(locale, key), `${key} (${locale})`).not.toBe(key);
      }
    }
    const page = source('pages/FleetSettingsPage.tsx');
    expect(page).toMatch(
      /FleetSettingKeys\.DefaultBranchName,\s*FleetSettingKeys\.FullEditBranchName,/u,
    );
    // A branch name may be English: neither branch box carries the Arabic-only rule.
    expect(page).toContain("BRANCH_NAME_KEYS.has(key) ? {} : { rule: 'arabic' as const }");
  });
});
