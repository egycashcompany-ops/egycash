// Headless-chromium PDF driver (contracts design D8/A21, approved Q1). Disabled unless
// CHROMIUM_PATH points at a chromium binary — dev/CI stay hermetic and the print-view
// fallback covers exports. Deterministic settings: A4, fixed margins, printBackground,
// no browser headers/footers (the document carries its own A14 integrity line).
import { type Browser } from 'puppeteer-core';
import { env } from '../config/env';
import { logger } from '../logging/logger';

export const pdfDriverEnabled = (): boolean => env.CHROMIUM_PATH !== '';

/** A picture a page asks for by address instead of carrying it inside its own HTML. */
export interface PdfAsset {
  mime: string;
  body: Buffer;
}

/** Where a page finds its assets. `.invalid` never resolves, so a missed one cannot leave the host. */
export const PDF_ASSET_ORIGIN = 'https://pdf-asset.invalid';

/** A document with hundreds of megabytes of photos can outlast puppeteer's 30 seconds. */
const ASSET_RENDER_TIMEOUT_MS = 10 * 60_000;

/**
 * Renders a page to PDF. Null when the driver is off.
 *
 * Photos by the dozen go in `assets`, keyed by the address the HTML uses for them, and each one
 * reaches Chromium on its own. Written into the HTML as `data:` URIs they are a single message,
 * and past about 100 MB that message kills the tab («Target closed»).
 */
export const renderPdfFromHtml = async (
  html: string,
  assets: ReadonlyMap<string, PdfAsset> = new Map(),
): Promise<Buffer | null> => {
  if (!pdfDriverEnabled()) return null;
  const { default: puppeteer } = await import('puppeteer-core');
  const browser = await puppeteer.launch({
    executablePath: env.CHROMIUM_PATH,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
    ...(assets.size > 0 ? { protocolTimeout: ASSET_RENDER_TIMEOUT_MS } : {}),
  });
  try {
    const page = await browser.newPage();
    const delivered = new Set<string>();
    const deliveries: Promise<void>[] = [];
    if (assets.size > 0) {
      page.setDefaultTimeout(ASSET_RENDER_TIMEOUT_MS);
      await page.setRequestInterception(true);
      page.on('request', (request) => {
        const url = request.url();
        const asset = assets.get(url);
        const answer =
          asset === undefined
            ? request.continue()
            : request
                .respond({ status: 200, contentType: asset.mime, body: asset.body })
                .then(() => void delivered.add(url));
        deliveries.push(answer.catch((error: unknown) => logger.warn({ err: error }, 'pdf asset not delivered')));
      });
    }
    await page.setContent(html, { waitUntil: 'load' });
    await Promise.all(deliveries);
    // A photo that never arrived prints as an empty box and the document still looks finished.
    if (delivered.size < assets.size) {
      throw new Error(`PDF render: ${assets.size - delivered.size} of ${assets.size} images did not load`);
    }
    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: false,
      ...(assets.size > 0 ? { timeout: ASSET_RENDER_TIMEOUT_MS } : {}),
    });
    return Buffer.from(pdf);
  } finally {
    await browser.close().catch((error: unknown) => {
      logger.warn({ err: error }, 'chromium close failed');
    });
  }
};

/** How long the software check waits for Chromium to start and say its version. */
export const CHROMIUM_VERSION_TIMEOUT_MS = 20_000;

/** Pure: "HeadlessChrome/131.0.6778.85" → "131.0.6778.85"; null when no version is in it. */
export const chromiumVersionOf = (product: string): string | null =>
  /\/(\d+(?:\.\d+)+)/.exec(product)?.[1] ?? null;

/**
 * The version of the Chromium PDFs are rendered with — launched, asked, closed. For the worker's
 * software check (/system/stack), once a day, never on a page view: a launch costs a second or two.
 *
 * Null when the driver is off (no CHROMIUM_PATH), when Chromium does not start, or when it has not
 * answered within the timeout. Never throws, and a browser that starts after the timeout is closed
 * as soon as it does.
 */
export const chromiumVersion = async (
  timeoutMs: number = CHROMIUM_VERSION_TIMEOUT_MS,
): Promise<string | null> => {
  if (!pdfDriverEnabled()) return null;
  const held: { browser: Browser | null; abandoned: boolean } = { browser: null, abandoned: false };
  const ask = (async (): Promise<string | null> => {
    const { default: puppeteer } = await import('puppeteer-core');
    const browser = await puppeteer.launch({
      executablePath: env.CHROMIUM_PATH,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    if (held.abandoned) {
      await browser.close().catch(() => undefined);
      return null;
    }
    held.browser = browser;
    return chromiumVersionOf(await browser.version());
  })().catch((error: unknown) => {
    logger.warn({ err: error }, 'chromium version not read');
    return null;
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      ask,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => {
          held.abandoned = true;
          resolve(null);
        }, timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    held.abandoned = true;
    await held.browser?.close().catch(() => undefined);
  }
};
