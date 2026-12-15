// Photos handed over beside the HTML: each is answered from memory, and a page that did not get all
// of them is an error, not a document with empty boxes in it.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = (request: unknown) => void;

const h = vi.hoisted(() => ({ asks: [] as string[], answered: [] as unknown[], closed: 0, intercepting: false }));

vi.mock('../config/env', () => ({ env: { CHROMIUM_PATH: '/chromium' } }));
vi.mock('../logging/logger', () => ({ logger: { warn: vi.fn() } }));
vi.mock('puppeteer-core', () => ({
  default: {
    launch: async () => {
      const listeners: Listener[] = [];
      const page = {
        setDefaultTimeout: vi.fn(),
        setRequestInterception: async (on: boolean) => void (h.intercepting = on),
        on: (_event: string, listener: Listener) => void listeners.push(listener),
        setContent: async () => {
          for (const url of h.asks) {
            for (const listener of listeners) {
              listener({
                url: () => url,
                continue: async () => undefined,
                respond: async (answer: unknown) => void h.answered.push(answer),
              });
            }
          }
        },
        pdf: async () => new Uint8Array([1, 2, 3]),
      };
      return {
        newPage: async () => page,
        close: async () => void (h.closed += 1),
        version: async () => 'HeadlessChrome/131.0.6778.85',
      };
    },
  },
}));

const { PDF_ASSET_ORIGIN, chromiumVersion, chromiumVersionOf, renderPdfFromHtml } =
  await import('./chromium-pdf');

const ONE = `${PDF_ASSET_ORIGIN}/1`;
const TWO = `${PDF_ASSET_ORIGIN}/2`;
const photo = { mime: 'image/jpeg', body: Buffer.from('photo') };

beforeEach(() => {
  h.asks = [];
  h.answered = [];
  h.closed = 0;
  h.intercepting = false;
});

describe('rendering a page whose photos come beside it', () => {
  it('answers each address with its own bytes', async () => {
    h.asks = [ONE, TWO];
    const pdf = await renderPdfFromHtml('<p></p>', new Map([[ONE, photo], [TWO, photo]]));
    expect(pdf).toEqual(Buffer.from([1, 2, 3]));
    expect(h.answered).toEqual(Array(2).fill({ status: 200, contentType: 'image/jpeg', body: photo.body }));
  });

  it('refuses to print when a photo never loaded, and still closes the browser', async () => {
    h.asks = [ONE];
    await expect(renderPdfFromHtml('<p></p>', new Map([[ONE, photo], [TWO, photo]]))).rejects.toThrow(
      '1 of 2 images did not load',
    );
    expect(h.closed).toBe(1);
  });

  it('leaves every other document as it was: nothing is intercepted', async () => {
    await renderPdfFromHtml('<p></p>');
    expect(h.intercepting).toBe(false);
  });
});

describe('the Chromium version the software page shows', () => {
  it('reads the version out of the browser product string', () => {
    expect(chromiumVersionOf('HeadlessChrome/131.0.6778.85')).toBe('131.0.6778.85');
    expect(chromiumVersionOf('Chrome/120.0.6099.109')).toBe('120.0.6099.109');
    expect(chromiumVersionOf('unknown')).toBeNull();
  });

  it('launches, asks and closes the browser', async () => {
    expect(await chromiumVersion()).toBe('131.0.6778.85');
    expect(h.closed).toBe(1);
  });
});
