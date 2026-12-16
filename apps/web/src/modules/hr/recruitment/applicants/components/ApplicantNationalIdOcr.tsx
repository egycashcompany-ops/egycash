// Applicants' binding of the reusable National-ID OCR flow. It supplies the module-specific
// extractor (upload the two images, then call the HR OCR endpoint) and forwards the reviewed,
// confirmed fields to the caller. All the capture + review UI lives in the shared `NationalIdOcr`
// component, so Employees / KYC / etc. reuse it with their own binding.
//
// THE UPLOAD GOES THROUGH HR'S OWN ENDPOINT, and that is the fix for a bug an HR user hit on the
// live site: «لا توجد فئة ملفات للصور مُهيّأة» on every attempt, while the admin account worked.
// Nothing was misconfigured. This screen used to find the National-ID category by listing
// `/platform/file-categories` and then upload through `POST /platform/files` — routes behind
// `file.view` and `file.create`. No HR role holds either, and `file.view` should not be granted to
// get a card read: it lists files across the whole system, ID cards included. So the category list
// came back empty and the screen blamed the category.
//
// `POST /hr/applicants/national-id-card/upload` needs `applicant.create` — the same key
// registering an applicant needs, which is the act this is a step inside — and resolves the
// category server-side, so the browser never asks what categories exist.
//
// THE UPLOADS ARE STILL FILED BY KIND. The server files them in the National-ID category, which is
// what the security-check package reads when it prints one card per page, and it ensures that
// category as it reads it — so a database seeded before the category existed gets it created on
// first use rather than failing.
//
// The scan runs BEFORE the applicant exists, so these uploads still land on a scratch reference:
// `onScanned` hands their ids up so the register call can name them and the server can copy them
// onto the applicant it creates.
//
// THE CARD IS KEPT WHETHER OR NOT IT WAS READ. Reading is a help for typing the fields; the photos
// are the record. HR that picked both sides and pressed save without «extract» used to lose them —
// nothing was uploaded, so nothing reached the applicant's documents or the automatic crop and turn.
// `onPhotosChange` reports the photos as they are picked, and `cardFilesToRegister` uploads at save
// any side the scan did not already upload.
import { type NationalIdCardSide } from '@ecms/contracts';
import { useT } from '../../../../../platform/localization/useT';
import { toast } from '../../../../../shared/ui/toast/toast-store';
import {
  NationalIdOcr,
  type NationalIdExtractor,
  type NationalIdPhotos,
  type NationalIdReviewData,
} from '../../../../../shared/national-id';
import { useOcrExtract } from '../api/applicant-queries';
import { uploadNationalIdCardScan } from '../api/applicant-api';
import { ocrErrorKey } from './ocr-error';

/** One scanned image and what it shows. */
export interface ScannedCardFile {
  id: string;
  side: NationalIdCardSide;
  /** The picked photo this upload came from — for the holder's photo, the front it was cut from. */
  from?: File;
}

/** Uploads one card image through HR's own endpoint; the server files it by kind. */
export const uploadCardScan = async (file: File): Promise<string> => {
  const form = new FormData();
  form.append('file', file);
  const uploaded = await uploadNationalIdCardScan(form);
  return uploaded.fileId;
};

/**
 * The card images to file with the applicant being registered: the photo of each side picked NOW.
 * A side the scan already uploaded reuses that upload; a side picked but never read is uploaded
 * here. A scan of a photo since replaced or removed is left out, and so is the holder's photo cut
 * from a front that is no longer the one picked.
 */
export const cardFilesToRegister = async (
  photos: NationalIdPhotos,
  scanned: readonly ScannedCardFile[],
  upload: (file: File) => Promise<string> = uploadCardScan,
): Promise<ScannedCardFile[]> => {
  const sides = (['front', 'back'] as const).flatMap((side) => {
    const photo = photos[side];
    return photo === null ? [] : [{ side, photo }];
  });
  const filed = await Promise.all(
    sides.map(async ({ side, photo }): Promise<ScannedCardFile> => {
      const done = scanned.find((s) => s.side === side && s.from === photo);
      return { id: done?.id ?? (await upload(photo)), side, from: photo };
    }),
  );
  const portrait = scanned.find(
    (s) => s.side === 'portrait' && photos.front !== null && s.from === photos.front,
  );
  return portrait === undefined ? filed : [...filed, portrait];
};

/** A `data:image/jpeg;base64,…` URL as a File to upload. */
const dataUrlToFile = (dataUrl: string, name: string): File => {
  const [, body = ''] = dataUrl.split(',', 2);
  const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return new File([bytes], name, { type: 'image/jpeg' });
};

export const ApplicantNationalIdOcr = ({
  onConfirm,
  onScanned,
  onPhotosChange,
}: {
  onConfirm: (data: NationalIdReviewData) => void;
  /** The images just uploaded — each side and the holder's photo — so a caller that is about to
   *  create the applicant can have them filed against it. Omitted by callers that do not create one. */
  onScanned?: (files: ScannedCardFile[]) => void;
  /** The photos picked for each side, read or not — so they are kept even if nobody reads them. */
  onPhotosChange?: (photos: NationalIdPhotos) => void;
}): JSX.Element => {
  const t = useT();
  const ocr = useOcrExtract();
  const uploadOne = uploadCardScan;

  const extract: NationalIdExtractor = async ({ frontFile, backFile }) => {
    try {
      const [frontFileId, backFileId] = await Promise.all([
        frontFile === null ? Promise.resolve(undefined) : uploadOne(frontFile),
        backFile === null ? Promise.resolve(undefined) : uploadOne(backFile),
      ]);
      const scanned: ScannedCardFile[] = [];
      if (frontFileId !== undefined && frontFile !== null)
        scanned.push({ id: frontFileId, side: 'front', from: frontFile });
      if (backFileId !== undefined && backFile !== null)
        scanned.push({ id: backFileId, side: 'back', from: backFile });
      onScanned?.(scanned);
      const result = await ocr.mutateAsync({
        ...(frontFileId === undefined ? {} : { frontFileId }),
        ...(backFileId === undefined ? {} : { backFileId }),
      });
      // The holder's photograph, cut from the front by the reader, is kept with the card so the
      // applicant's documents folder shows the face as well as both sides. A failure here never
      // fails the read: the card itself is already filed.
      const portrait = result.images?.portrait;
      if (portrait !== undefined && onScanned !== undefined && frontFile !== null) {
        try {
          const id = await uploadOne(dataUrlToFile(portrait, 'national-id-photo.jpg'));
          onScanned([...scanned, { id, side: 'portrait', from: frontFile }]);
        } catch {
          // the card is enough to register
        }
      }
      return result;
    } catch (error) {
      // One place for every way this can fail — the upload, the read, a timeout — because the
      // reader only ever needs one of two answers out of it: «your account may not do this, ask
      // an administrator» or «that did not work, try again». Rethrown so the shared component
      // still returns to the capture step rather than sitting on a spinner.
      toast.error(t(ocrErrorKey(error)));
      throw error;
    }
  };

  return (
    <NationalIdOcr
      extract={extract}
      onConfirm={onConfirm}
      {...(onPhotosChange === undefined ? {} : { onPhotosChange })}
    />
  );
};
