import { afterEach, describe, expect, it } from 'vitest';
import {
  extractNationalIdFields,
  nullNationalIdOcrProvider,
  resetNationalIdOcrProvider,
  setNationalIdOcrProvider,
} from './national-id-ocr';

afterEach(() => resetNationalIdOcrProvider());

describe('national-id OCR seam (OQ-30 abstraction)', () => {
  it('reports unavailable and extracts nothing with the default null stub', async () => {
    const result = await extractNationalIdFields({ frontFileId: 'x' });
    expect(result).toEqual({
      available: false,
      nationalId: null,
      fullNameAr: null,
      fullNameEn: null,
      address: null,
      city: null,
      maritalStatus: null,
      religion: null,
      nationalIdExpiry: null,
      derived: null,
    });
  });

  it('the null stub is the default provider', () => {
    expect(nullNationalIdOcrProvider.available).toBe(false);
  });

  it('derives birth date / gender / governorate from a read number (real, no dependency)', async () => {
    // 29001011500018 → century 2 = 19xx, born 1990-01-01, governorate 15 = Kafr El Sheikh,
    // gender digit (index 12) = 1 (odd) = male.
    setNationalIdOcrProvider({
      id: 'test',
      available: true,
      extract: () =>
        Promise.resolve({ nationalId: { value: '29001011500018', confidence: 'high' } }),
    });
    const result = await extractNationalIdFields({ frontFileId: 'f' });
    expect(result.available).toBe(true);
    expect(result.nationalId?.value).toBe('29001011500018');
    expect(result.derived).not.toBeNull();
    expect(result.derived?.gender).toBe('male');
    expect(result.derived?.governorate).toBe('Kafr El Sheikh');
    expect(result.derived?.birthDate.startsWith('1990-01-01')).toBe(true);
  });

  it('leaves derived null when the provider returns an unparseable number', async () => {
    setNationalIdOcrProvider({
      id: 'test',
      available: true,
      extract: () => Promise.resolve({ nationalId: { value: '000', confidence: 'low' } }),
    });
    const result = await extractNationalIdFields({ frontFileId: 'f' });
    expect(result.derived).toBeNull();
  });

  it('passes through the back-of-card fields a provider reads (name, marital, religion, expiry)', async () => {
    setNationalIdOcrProvider({
      id: 'test',
      available: true,
      extract: () =>
        Promise.resolve({
          fullNameAr: { value: 'محمد أحمد', confidence: 'high' },
          fullNameEn: { value: 'Mohamed Ahmed', confidence: 'medium' },
          maritalStatus: { value: 'متزوج', confidence: 'medium' },
          religion: { value: 'مسلم', confidence: 'low' },
          city: { value: 'طنطا', confidence: 'medium' },
          nationalIdExpiry: { value: '2030-01-01T00:00:00.000Z', confidence: 'medium' },
        }),
    });
    const result = await extractNationalIdFields({ frontFileId: 'f', backFileId: 'b' });
    expect(result.available).toBe(true);
    expect(result.fullNameAr?.value).toBe('محمد أحمد');
    expect(result.fullNameEn?.value).toBe('Mohamed Ahmed');
    expect(result.maritalStatus?.value).toBe('متزوج');
    expect(result.religion?.value).toBe('مسلم');
    expect(result.city?.value).toBe('طنطا');
    expect(result.nationalIdExpiry?.value).toBe('2030-01-01T00:00:00.000Z');
    // No number read → no derivation.
    expect(result.derived).toBeNull();
  });

  // The review has to know what the reader thought of each PHOTOGRAPH: a side it rejected still
  // produces values, and shown as values they are indistinguishable from read ones.
  it('carries the per-side photo verdicts a provider reports', async () => {
    setNationalIdOcrProvider({
      id: 'test',
      available: true,
      extract: () =>
        Promise.resolve({
          religion: { value: 'ستدم T', confidence: 'low' },
          quality: {
            front: { verdict: 'ok' as const, reasons: [] },
            back: { verdict: 'reject' as const, reasons: ['blurred'] },
          },
        }),
    });
    const result = await extractNationalIdFields({ frontFileId: 'f', backFileId: 'b' });
    expect(result.quality).toEqual({
      front: { verdict: 'ok', reasons: [] },
      back: { verdict: 'reject', reasons: ['blurred'] },
    });
  });

  it('reports no quality when the provider has none — the old shape, unchanged', async () => {
    setNationalIdOcrProvider({
      id: 'test',
      available: true,
      extract: () => Promise.resolve({ religion: { value: 'مسلم', confidence: 'high' } }),
    });
    const result = await extractNationalIdFields({ frontFileId: 'f' });
    expect(result.quality).toBeUndefined();
  });
});

// A READER THAT NEVER ANSWERED reads as «no reader», not as «nothing on the card».
//
// The provider used to flatten both into the same empty result, so the public apply page told
// candidates with sharp photographs to retake them while the sidecar was in a crash loop. One
// flag separates them, and it lands on the branch every caller already handles: `available: false`
// — the same answer as a deployment with no reader wired at all.
describe('extractNationalIdFields — a reader that did not answer', () => {
  const unavailable = { available: false, nationalId: null, derived: null } as const;

  it('reports unavailable, exactly as an unwired provider does', async () => {
    setNationalIdOcrProvider({
      id: 'test',
      available: true,
      extract: () => Promise.resolve({ unavailable: true }),
    });
    const result = await extractNationalIdFields({ frontFileId: 'f', backFileId: 'b' });
    expect(result).toMatchObject(unavailable);
    expect(result.fullNameAr).toBeNull();
    expect(result.quality).toBeUndefined();
  });

  it('keeps nothing the provider sent alongside it — an unanswered read has no findings', async () => {
    // Defensive: a provider should not send both, and if it does, the flag wins. Half a reading
    // from a reader that did not answer is the kind of value that becomes a wrong record.
    setNationalIdOcrProvider({
      id: 'test',
      available: true,
      extract: () =>
        Promise.resolve({
          unavailable: true as const,
          nationalId: { value: '28805152101234', confidence: 'high' as const },
          quality: { front: { verdict: 'reject' as const, reasons: ['blurred' as const] } },
        }),
    });
    const result = await extractNationalIdFields({ frontFileId: 'f', backFileId: 'b' });
    expect(result).toMatchObject(unavailable);
    expect(result.quality).toBeUndefined();
  });

  it('a provider that answered with nothing is still AVAILABLE — a real verdict on the photos', async () => {
    setNationalIdOcrProvider({ id: 'test', available: true, extract: () => Promise.resolve({}) });
    const result = await extractNationalIdFields({ frontFileId: 'f', backFileId: 'b' });
    expect(result.available).toBe(true);
    expect(result.nationalId).toBeNull();
  });
});
