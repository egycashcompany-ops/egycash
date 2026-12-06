// «إعدادات الكارنيه» — the signature's rules and the one-off signer copy's wiring, as pure decisions.
//
// The integration suite (`tests/integration/hr-id-card-settings.spec.ts`) proves them over HTTP and
// against a real mongo; this pins the logic in isolation: what counts as a signature picture, which
// file is THE signature, who the Files service lets near it, what the screen is told, and that the
// api — and only the api — starts the copy.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Types } from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import { type AuthContext } from '../../../../../shared/types';

// Only the category service is reached at import, and only by name.
vi.mock('../../../../../platform/files', () => ({ fileCategoryService: { ensure: vi.fn() } }));

const {
  ID_CARD_PRINT_GRANT,
  ID_CARD_SIGNATURE_MAX_BYTES,
  assertIdCardSignature,
  canEditIdCardSettings,
  canPrintIdCard,
  hrIdCardSignatureFileAuthorizers,
  idCardSignatureRef,
  isIdCardSignatureFile,
} = await import('./id-card-signature.files');
const { toIdCardSettingsDto } = await import('./id-card-settings.service');
const { ID_CARD_SIGNER_TO_DB_MARK } = await import('./signer-to-db');

const HERE = dirname(fileURLToPath(import.meta.url));
const API_ROOT = join(HERE, '..', '..', '..', '..', '..', '..');

/** Source with comments removed: a call commented out must not keep the guard green. */
const code = (path: string): string =>
  readFileSync(join(API_ROOT, path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PDF = Buffer.from('%PDF-1.7\n');

const binary = (mime: string, buffer: Buffer, size = buffer.length) => ({
  originalName: 'signature',
  mime,
  size,
  buffer,
});

const refusal = (run: () => unknown): { code: string; detail: string } => {
  try {
    run();
  } catch (error) {
    const e = error as { code: string; details?: { code: string }[] };
    return { code: e.code, detail: e.details?.[0]?.code ?? '' };
  }
  throw new Error('expected a refusal');
};

const ctxWith = (permissions: AuthContext['permissions']): AuthContext => ({
  userId: new Types.ObjectId().toString(),
  sessionId: 's',
  branchId: null,
  departmentId: null,
  sectionId: null,
  locale: 'en',
  permissions,
  permissionVersion: 1,
  isPrivileged: false,
});

const HR_COMPANY = ctxWith({ 'employee.editPersonal': 'organization' });
const HR_BRANCH = ctxWith({ 'employee.editPersonal': 'branch' });
const VIEWER = ctxWith({ 'employee.view': 'organization' });
const NOBODY = ctxWith({});

const [authorizer] = hrIdCardSignatureFileAuthorizers;
const ask = (ctx: AuthContext, intent: 'read' | 'write' | 'delete', entityId = 'company') =>
  authorizer?.authorize({ ctx, entityId, intent });

describe('the card print grant', () => {
  it('is the permission that already prints the card', () => {
    expect(ID_CARD_PRINT_GRANT).toBe('employee.editPersonal');
  });
});

describe('who reaches the signature (ADR-023)', () => {
  it('is one authorizer for its own entity type, that tells a delete apart', () => {
    expect(hrIdCardSignatureFileAuthorizers).toHaveLength(1);
    expect(authorizer?.entityType).toBe('idCardSignature');
    expect(authorizer?.understandsDelete).toBe(true);
  });

  it('lets anybody who may print a card read it, at any scope', async () => {
    expect(await ask(HR_COMPANY, 'read')).toBe(true);
    expect(await ask(HR_BRANCH, 'read')).toBe(true);
  });

  it('lets nobody else read it — seeing employees is not printing their cards', async () => {
    expect(await ask(VIEWER, 'read')).toBe(false);
    expect(await ask(NOBODY, 'read')).toBe(false);
  });

  it('lets only the print grant company-wide replace or remove it', async () => {
    for (const intent of ['write', 'delete'] as const) {
      expect(await ask(HR_COMPANY, intent), intent).toBe(true);
      expect(await ask(HR_BRANCH, intent), intent).toBe(false);
      expect(await ask(VIEWER, intent), intent).toBe(false);
    }
  });

  it('answers no for any other owner id of its type', async () => {
    for (const intent of ['read', 'write', 'delete'] as const) {
      expect(await ask(HR_COMPANY, intent, 'another'), intent).toBe(false);
    }
  });

  it('says the same as the service helpers', () => {
    expect(canPrintIdCard(HR_BRANCH)).toBe(true);
    expect(canPrintIdCard(VIEWER)).toBe(false);
    expect(canEditIdCardSettings(HR_COMPANY)).toBe(true);
    expect(canEditIdCardSettings(HR_BRANCH)).toBe(false);
  });
});

describe('which file is the signature', () => {
  it('is the one filed under the company owner of its type', () => {
    expect(isIdCardSignatureFile(idCardSignatureRef())).toBe(true);
    expect(
      isIdCardSignatureFile({ moduleId: 'hr', entityType: 'employeePhoto', entityId: 'company' }),
    ).toBe(false);
    expect(
      isIdCardSignatureFile({ moduleId: 'hr', entityType: 'idCardSignature', entityId: 'x' }),
    ).toBe(false);
    expect(isIdCardSignatureFile(undefined)).toBe(false);
  });
});

describe('what counts as a signature picture', () => {
  it('takes a PNG or JPEG, labelled by what its bytes are', () => {
    expect(assertIdCardSignature(binary('image/png', PNG)).mime).toBe('image/png');
    // A PNG sent with a JPEG label is filed as the PNG it is.
    expect(assertIdCardSignature(binary('image/jpeg', PNG)).mime).toBe('image/png');
    expect(assertIdCardSignature(binary('image/jpeg', JPEG)).mime).toBe('image/jpeg');
  });

  it('refuses another kind of file, whatever it is called', () => {
    expect(refusal(() => assertIdCardSignature(binary('application/pdf', PDF))).detail).toBe(
      'UNSUPPORTED_MEDIA_TYPE',
    );
    expect(refusal(() => assertIdCardSignature(binary('image/png', PDF))).detail).toBe(
      'UNSUPPORTED_MEDIA_TYPE',
    );
  });

  it('refuses a picture over its size', () => {
    expect(
      refusal(() =>
        assertIdCardSignature(binary('image/png', PNG, ID_CARD_SIGNATURE_MAX_BYTES + 1)),
      ).detail,
    ).toBe('TOO_LARGE');
  });
});

describe('what the print screen is told', () => {
  it('reads an unsaved set-up as no signer and no signature', () => {
    expect(toIdCardSettingsDto(null, HR_BRANCH)).toEqual({
      signerName: '',
      signerTitle: '',
      hasSignature: false,
      signatureUploadedAt: null,
      version: null,
      canEdit: false,
    });
  });

  it('says whether a signature is on file, and who may change it', () => {
    const at = new Date('2026-12-01T10:00:00.000Z');
    const row = {
      signerName: 'موقّع تجريبي',
      signerTitle: 'مدير تجريبي',
      signatureFileId: new Types.ObjectId(),
      signatureUploadedAt: at,
      __v: 4,
    } as unknown as Parameters<typeof toIdCardSettingsDto>[0];
    expect(toIdCardSettingsDto(row, HR_COMPANY)).toEqual({
      signerName: 'موقّع تجريبي',
      signerTitle: 'مدير تجريبي',
      hasSignature: true,
      signatureUploadedAt: at.toISOString(),
      version: 4,
      canEdit: true,
    });
  });
});

describe('the one-off signer copy is started by the deploy', () => {
  it('runs once per version', () => {
    expect(ID_CARD_SIGNER_TO_DB_MARK).toBe('go-live:hr-id-card-signer-to-db:v1');
  });

  it('the api starts it', () => {
    expect(code('src/server.ts')).toContain('startIdCardSignerToDbGoLive();');
  });

  // Not the worker: HR's one-off steps run from the api alone (see the step's header).
  it('the worker does not', () => {
    expect(code('src/worker.ts')).not.toContain('startIdCardSignerToDbGoLive');
  });
});
