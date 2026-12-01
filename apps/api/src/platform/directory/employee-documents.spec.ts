// The employee-documents seam's fail-closed contract (SEC-4).
//
// The integration spec next door exercises the seam with HR's real provider registered, which is
// the half that proves it works. THIS is the other half, and the one that spec cannot reach: what
// happens on a deployment where nothing has registered a provider at all.
//
// `null`, NOT AN EMPTY SET, for both the read and the write. «No papers on file» and «we cannot
// ask» are different answers, and on a screen a clerk uses to chase a packet the first reads as a
// gap to fill while the second is broken infrastructure. The consumer decides which status its own
// contract gives that; this file refuses to invent either answer.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type AuthContext } from '../../shared/types';
import {
  clearEmployeeDocumentsProvider,
  getEmployeeDocuments,
  hasEmployeeDocumentsProvider,
  registerEmployeeDocumentsProvider,
  uploadEmployeeDocument,
  type EmployeeDocumentSet,
  type EmployeeDocumentUpload,
} from './employee-documents';

const EMPTY_SET: EmployeeDocumentSet = { setId: null, completed: false, items: [] };

const FILLED: EmployeeDocumentSet = {
  setId: 'set-1',
  completed: false,
  items: [
    {
      typeKey: 'securityClearance',
      typeName: { ar: 'الموافقة الأمنية', en: 'Security clearance' },
      required: true,
      file: null,
    },
  ],
};

const ctx = { userId: 'u-1' } as AuthContext;
const binary = {
  originalName: 'a.pdf',
  mime: 'application/pdf',
  size: 4,
  buffer: Buffer.from('%PDF'),
};

afterEach(clearEmployeeDocumentsProvider);

describe('with no provider registered', () => {
  it('says so, rather than making a consumer guess from an empty answer', () => {
    expect(hasEmployeeDocumentsProvider()).toBe(false);
  });

  it('answers null for the read — «we cannot ask», not «he owes nothing»', async () => {
    await expect(getEmployeeDocuments('e-1')).resolves.toBeNull();
  });

  it('answers null for the write, and stores nothing', async () => {
    await expect(
      uploadEmployeeDocument({ ctx, employeeId: 'e-1', typeKey: 'securityClearance', binary }),
    ).resolves.toBeNull();
  });
});

describe('with a provider registered', () => {
  it('hands the read straight through', async () => {
    registerEmployeeDocumentsProvider({
      list: async () => FILLED,
      upload: async () => EMPTY_SET,
    });
    expect(hasEmployeeDocumentsProvider()).toBe(true);
    await expect(getEmployeeDocuments('e-1')).resolves.toEqual(FILLED);
  });

  it('hands the write through WITH the caller’s context — the provider decides with it', async () => {
    const upload = vi.fn(async (_input: EmployeeDocumentUpload) => FILLED);
    registerEmployeeDocumentsProvider({ list: async () => EMPTY_SET, upload });
    await uploadEmployeeDocument({
      ctx,
      employeeId: 'e-1',
      typeKey: 'securityClearance',
      binary,
      notes: 'من القسم',
    });
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload.mock.calls[0]?.[0]).toMatchObject({
      ctx,
      employeeId: 'e-1',
      typeKey: 'securityClearance',
      notes: 'من القسم',
    });
  });

  it('does NOT catch the provider’s refusal — a module’s status has to survive the crossing', async () => {
    // The failure worth fearing: a seam that swallowed HR's 409 and answered 500 would turn
    // «this paper is already filed» into «something went wrong», on the one screen whose whole
    // job is telling a clerk which paper is missing.
    const refusal = new Error('a document for this type already exists — replace it instead');
    registerEmployeeDocumentsProvider({
      list: async () => {
        throw refusal;
      },
      upload: async () => {
        throw refusal;
      },
    });
    await expect(getEmployeeDocuments('e-1')).rejects.toBe(refusal);
    await expect(
      uploadEmployeeDocument({ ctx, employeeId: 'e-1', typeKey: 'securityClearance', binary }),
    ).rejects.toBe(refusal);
  });

  it('lets the LAST registration win, as every seam on this platform does', async () => {
    registerEmployeeDocumentsProvider({
      list: async () => EMPTY_SET,
      upload: async () => EMPTY_SET,
    });
    registerEmployeeDocumentsProvider({ list: async () => FILLED, upload: async () => FILLED });
    await expect(getEmployeeDocuments('e-1')).resolves.toEqual(FILLED);
  });
});
