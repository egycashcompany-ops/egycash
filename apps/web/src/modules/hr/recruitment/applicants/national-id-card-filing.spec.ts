// The scanned card has to become a FILED card, checked by source.
//
// Three links in a chain that no runtime test in this package can observe end to end, and each one
// silently produced nothing before:
//
//   1. THE SCAN IS FILED BY KIND, BY THE SERVER. It used to go to whichever category happened to
//      allow an image first — which could be the applicant-source ICON category — so nothing
//      downstream could tell a scanned card from any other picture. Choosing the category in the
//      BROWSER was then its own bug: finding it meant listing `/platform/file-categories`, which
//      needs `file.view`, so an HR user got an empty list and «لا توجد فئة ملفات للصور مُهيّأة».
//   2. THE IDS REACH THE REGISTER CALL. The scan runs before the applicant exists, so its uploads
//      land on a scratch reference; unless the ids travel with the registration, nothing ever
//      connects them to the person they were read from.
//   3. THE CATEGORY IS THE ONE THE PACKAGE READS. A card filed under any other key is a card the
//      security-check form will never print.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { APPLICANT_NATIONAL_ID_FILE_CATEGORY } from '@ecms/contracts';

const HERE = dirname(fileURLToPath(import.meta.url));
const read = (file: string): string => readFileSync(resolve(HERE, file), 'utf8');
/** Prose may describe the old behaviour; only CODE may still perform it. */
const code = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');

const OCR = code(read('./components/ApplicantNationalIdOcr.tsx'));
const FORM = code(read('./components/ApplicantForm.tsx'));
const API = code(read('./api/applicant-api.ts'));

describe('the scan is filed by kind, and the server picks the kind', () => {
  const SERVICE = code(
    read(
      '../../../../../../../apps/api/src/modules/hr/recruitment/applicants/applicant.service.ts',
    ),
  );

  it('uploads through HR’s own endpoint, not the generic Files route', () => {
    expect(API).toContain("upload<{ fileId: string }>('/hr/applicants/national-id-card/upload'");
    expect(OCR).toContain('uploadNationalIdCardScan');
  });

  /**
   * The screen must not ask what categories exist. That request is the bug: it needs `file.view`,
   * an HR role does not hold it, and the empty answer was reported as a missing category.
   */
  it('never lists file categories, and never names one in the upload', () => {
    expect(OCR).not.toContain('useFileCategories');
    expect(OCR).not.toContain('categoryId');
    expect(OCR).not.toContain('APPLICANT_NATIONAL_ID_FILE_CATEGORY');
    expect(OCR).not.toContain('noCategory');
  });

  /** The category is resolved — and ensured — server-side, so a database missing it still scans. */
  it('resolves the National-ID category on the server, creating it if absent', () => {
    expect(SERVICE).toContain('uploadNationalIdCardScan');
    expect(SERVICE).toContain('await resolveNationalIdCardCategoryId()');
  });
});

describe('the ids reach the registration', () => {
  it('the scanner reports what it uploaded, each image with the side it shows', () => {
    expect(OCR).toContain('onScanned?.(scanned)');
    // Only the sides that exist — a card scanned front-only must not report an undefined — each
    // with the photo it came from, so the form can tell a scan of the photo picked now.
    expect(OCR).toContain("scanned.push({ id: frontFileId, side: 'front', from: frontFile })");
    expect(OCR).toContain("scanned.push({ id: backFileId, side: 'back', from: backFile })");
    // The holder's photo, cut out by the reader, is kept with the card.
    expect(OCR).toContain("side: 'portrait'");
  });

  /**
   * A card picked and saved WITHOUT «extract» is filed too: the form learns the photos as they are
   * picked and uploads at save any side the scan did not (behaviour in
   * `card-files-to-register.spec.ts`).
   */
  it('the form files every picked photo with the register body, read or not', () => {
    expect(FORM).toContain('onScanned={setCardFileIds}');
    expect(FORM).toContain('onPhotosChange={setCardPhotos}');
    expect(FORM).toContain('cards = await cardFilesToRegister(cardPhotos, cardFileIds)');
    expect(FORM).toContain('nationalIdCardFileIds: cards.map((c) => c.id)');
    expect(FORM).toContain('nationalIdCardSides: cards.map((c) => c.side)');
    // …and sends nothing at all when no card was picked, rather than an empty array.
    expect(FORM).toContain('cards.length === 0');
  });
});

describe('the category is the one the package reads', () => {
  it('is the shared constant, so the writer and the reader cannot drift apart', () => {
    expect(APPLICANT_NATIONAL_ID_FILE_CATEGORY).toBe('hr-applicant-national-id');
  });
});
