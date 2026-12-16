// The card reader's «cut» answer, as the API takes it.
//
// A cut is FILED as the card's next version, so a body the API does not fully trust must never
// become a file: anything but a found card, in exactly the shape expected, is «not found» and the
// photo is left as it is. A reader that is down is «unavailable» — said, never thrown.
//
// `fetch` is stubbed; no reader runs. The «image» is a few made-up bytes that start like a JPEG.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setOutboundPolicyForTests } from '../../../../infrastructure/http/outbound';

beforeAll(() =>
  setOutboundPolicyForTests({ allowHosts: [], pinnedHosts: ['nid-ocr'], allowPrivate: false }),
);
afterAll(() => setOutboundPolicyForTests(null));

vi.mock('../../../../platform/files', () => ({ fileService: { readEntityOwnedBuffer: vi.fn() } }));

import { PaddleNationalIdOcrProvider } from './paddle-ocr-provider';

const provider = new PaddleNationalIdOcrProvider({ baseUrl: 'http://nid-ocr:8099/', retries: 0 });

/** Made-up bytes that begin like a JPEG, so their base64 begins `/9j/`. */
const FAKE_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
const PHOTO = Buffer.from('made-up-photo-bytes');

const found = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  action: 'cut',
  side: 'back',
  turned: 180,
  uprightKnown: true,
  foundByDesign: true,
  notes: ['found-by-design'],
  corners: [
    [0.1, 0.2],
    [0.9, 0.2],
    [0.9, 0.8],
    [0.1, 0.8],
  ],
  imageBase64: FAKE_JPEG.toString('base64'),
  ...over,
});

const respond = (body: unknown, status = 200): ReturnType<typeof vi.fn> => {
  const fetch = vi
    .fn()
    .mockResolvedValue({ ok: status < 400, status, json: () => Promise.resolve(body) });
  vi.stubGlobal('fetch', fetch);
  return fetch;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('PaddleNationalIdOcrProvider.cutCard', () => {
  it('posts the photo and the side to /cut, and takes back the cut card', async () => {
    const fetch = respond(found());
    const result = await provider.cutCard(PHOTO, 'back');

    const [url, init] = fetch.mock.calls[0] as [string, { method: string; body: string }];
    expect(url).toBe('http://nid-ocr:8099/cut');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({
      imageBase64: PHOTO.toString('base64'),
      side: 'back',
      returnPortrait: true,
    });
    expect(result).toEqual({
      status: 'found',
      image: FAKE_JPEG,
      side: 'back',
      turned: 180,
      corners: [
        [0.1, 0.2],
        [0.9, 0.2],
        [0.9, 0.8],
        [0.1, 0.8],
      ],
      notWhole: false,
    });
  });

  it('sends no side when the photo is not tagged with one', async () => {
    const fetch = respond(found());
    await provider.cutCard(PHOTO, null);
    const [, init] = fetch.mock.calls[0] as [string, { body: string }];
    expect(JSON.parse(init.body)).toEqual({
      imageBase64: PHOTO.toString('base64'),
      returnPortrait: true,
    });
  });

  // The holder's portrait, cut by the reader from a front found by its print.
  it('takes back the portrait cut from a front', async () => {
    respond(found({ side: 'front', portraitBase64: FAKE_JPEG.toString('base64') }));
    const result = await provider.cutCard(PHOTO, 'front');
    expect(result.status === 'found' && result.portrait).toEqual(FAKE_JPEG);
  });

  it('never takes a portrait from a back', async () => {
    respond(found({ side: 'back', portraitBase64: FAKE_JPEG.toString('base64') }));
    const result = await provider.cutCard(PHOTO, 'back');
    expect(result.status).toBe('found');
    expect(result.status === 'found' && 'portrait' in result).toBe(false);
  });

  it.each([
    ['not a JPEG', Buffer.from('GIF89a made-up').toString('base64')],
    ['not base64', 'not base64!'],
    ['empty', ''],
    ['a number', 42],
  ])('drops a portrait that is %s, and still takes the cut', async (_label, portraitBase64) => {
    respond(found({ side: 'front', portraitBase64 }));
    const result = await provider.cutCard(PHOTO, 'front');
    expect(result.status).toBe('found');
    expect(result.status === 'found' && 'portrait' in result).toBe(false);
  });

  it('says when part of the card is outside the photo', async () => {
    respond(found({ notes: ['found-by-design', 'card-not-whole-in-photo'] }));
    const result = await provider.cutCard(PHOTO, 'front');
    expect(result.status === 'found' && result.notWhole).toBe(true);
  });

  it.each([
    ['not found by its print', { foundByDesign: false }],
    ['kept as it came', { action: 'kept', imageBase64: undefined }],
    ['an unknown side', { side: 'portrait' }],
    ['a turn that is not a quarter', { turned: 45 }],
    [
      'three corners',
      {
        corners: [
          [0, 0],
          [1, 0],
          [1, 1],
        ],
      },
    ],
    [
      'a corner that is not two numbers',
      {
        corners: [
          [0, 0],
          [1, 0],
          [1, 'x'],
          [0, 1],
        ],
      },
    ],
    [
      'an image that is not a JPEG',
      { imageBase64: Buffer.from('GIF89a-made-up').toString('base64') },
    ],
    ['an image that is not base64', { imageBase64: '/9j/<script>' }],
    ['no image at all', { imageBase64: '' }],
    ['an image far too large', { imageBase64: `/9j/${'A'.repeat(14_000_000)}` }],
  ])('files nothing for %s', async (_name, over) => {
    respond(found(over));
    expect(await provider.cutCard(PHOTO, 'front')).toEqual({ status: 'notFound' });
  });

  // A broken or unreadable photo is about that photo: it is left as it is, never retried as if the
  // reader were down — which would also stop a run over every card at the first bad photo.
  it.each([400, 413, 415, 422])(
    'leaves a photo the reader could not read (%i) as it is',
    async (status) => {
      const fetch = respond({ error: 'image could not be read' }, status);
      expect(await provider.cutCard(PHOTO, 'front')).toEqual({ status: 'notFound' });
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );

  it.each([401, 403, 404])(
    'is unavailable when the reader turns the request itself away (%i)',
    async (status) => {
      respond({}, status);
      expect(await provider.cutCard(PHOTO, 'front')).toEqual({ status: 'unavailable' });
    },
  );

  it('is unavailable, never a throw, when the reader is down', async () => {
    respond({}, 503);
    expect(await provider.cutCard(PHOTO, 'front')).toEqual({ status: 'unavailable' });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('connect ECONNREFUSED')));
    expect(await provider.cutCard(PHOTO, 'front')).toEqual({ status: 'unavailable' });
  });
});
