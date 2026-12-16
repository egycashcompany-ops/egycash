// Opt-in registration of the local PaddleOCR provider (OQ-30).
//
// Called once at boot. Without `NATIONAL_ID_OCR_URL` nothing is registered and the null stub stays
// in place — an existing deployment that does not run the sidecar behaves exactly as before, and
// `/hr/applicants/ocr/national-id` keeps answering `available: false`. That is what makes this
// safe to merge ahead of the sidecar actually being deployed anywhere.
//
// Registration deliberately does NOT probe the sidecar. A health check here would either block
// boot on a slow model load or, worse, decide the provider is unavailable because the sidecar
// happened to still be starting — and then stay wrong until the next restart. The provider
// degrades PER REQUEST instead, and reports which kind of failure it was: an attempt that never
// reached the reader comes back `unavailable`, so the extraction reads `available: false` exactly
// as it does when nothing is wired at all (`national-id-ocr.ts`). The review dialog then says the
// reader is down and the user types the card in manually, and the public apply page answers
// `ID_OCR_UNAVAILABLE` — «try again in a few minutes» — rather than blaming the photograph.
// Recruitment never stops because OCR is down.
//
// So `available: true` on this provider means «a reader is configured», never «a reader is up».
// Nothing here can know the second thing, which is why the per-request answer has to carry it.
import { env } from '../../../../infrastructure/config/env';
import { logger } from '../../../../infrastructure/logging/logger';
import { setNationalIdOcrProvider } from './national-id-ocr';
import { PaddleNationalIdOcrProvider } from './paddle-ocr-provider';

let registered = false;

/** Idempotent — safe to call from module load and from tests. */
export const registerNationalIdOcrProvider = (): void => {
  if (registered) return;
  const baseUrl = env.NATIONAL_ID_OCR_URL;
  if (baseUrl === undefined || baseUrl === '') {
    // Said in BOTH processes: on the worker it is why no card photo is ever cut there, even when the
    // app has a reader (docs/09-guides/railway-deployment.md §6).
    logger.info(
      'national-id OCR: no NATIONAL_ID_OCR_URL — this process neither reads nor cuts ID cards (null stub)',
    );
    return;
  }
  registered = true;
  setNationalIdOcrProvider(
    new PaddleNationalIdOcrProvider({
      baseUrl,
      timeoutMs: env.NATIONAL_ID_OCR_TIMEOUT_MS,
      ...(env.NATIONAL_ID_OCR_ACCESS_CODE === undefined ? {} : { accessCode: env.NATIONAL_ID_OCR_ACCESS_CODE }),
    }),
  );
  logger.info({ baseUrl }, 'national-id OCR: local PaddleOCR provider registered');
};

/** Test-only: allow a suite to re-register after resetting the seam. */
export const resetNationalIdOcrProviderRegistration = (): void => {
  registered = false;
};
