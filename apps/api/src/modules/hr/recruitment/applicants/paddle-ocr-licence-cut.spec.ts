// The card reader's «cut» answer for a VEHICLE LICENCE, as the API takes it.
//
// The cut is filed as the licence photo's next version, so only a licence the reader found by its
// QR code, in exactly the shape expected, becomes a file. An older reader that does not know
// `kind` answers with an ID-card cut: that is «not found», never taken for a licence.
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

const FAKE_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
const PHOTO = Buffer.from('made-up-photo-bytes');

const found = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  kind: 'vehicleLicence',
  action: 'cut',
  side: 'licence',
  turned: 270,
  uprightKnown: true,
  foundByDesign: false,
  foundByQr: true,
  notes: ['found-by-qr'],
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

describe('PaddleNationalIdOcrProvider.cutVehicleLicence', () => {
  it('asks /cut for a vehicle licence and takes back the cut licence', async () => {
    const fetch = respond(found());
    const result = await provider.cutVehicleLicence(PHOTO);
    expect(result).toEqual({ status: 'found', image: FAKE_JPEG, turned: 270, notWhole: false });
    const [url, init] = fetch.mock.calls[0] as [string, { body: string }];
    expect(url).toBe('http://nid-ocr:8099/cut');
    expect(JSON.parse(init.body)).toEqual({
      imageBase64: PHOTO.toString('base64'),
      kind: 'vehicleLicence',
    });
  });

  it('says when part of the licence is outside the photo', async () => {
    respond(found({ notes: ['found-by-qr', 'card-not-whole-in-photo'] }));
    const result = await provider.cutVehicleLicence(PHOTO);
    expect(result).toMatchObject({ status: 'found', notWhole: true });
  });

  it.each([
    ['no QR code was found', { foundByQr: false, action: 'kept', imageBase64: undefined }],
    ['an older reader answered with an ID card cut', { kind: undefined, foundByQr: undefined }],
    ['the turn is not a quarter turn', { turned: 45 }],
    ['the picture is not a JPEG', { imageBase64: Buffer.from('not a picture').toString('base64') }],
  ])('is not found when %s', async (_label, over) => {
    respond(found(over));
    expect(await provider.cutVehicleLicence(PHOTO)).toEqual({ status: 'notFound' });
  });

  it('is not found when the reader could not read the photo', async () => {
    respond({ error: 'image could not be read' }, 400);
    expect(await provider.cutVehicleLicence(PHOTO)).toEqual({ status: 'notFound' });
  });

  it('is unavailable when the reader is down', async () => {
    respond({ error: 'down' }, 503);
    expect(await provider.cutVehicleLicence(PHOTO)).toEqual({ status: 'unavailable' });
  });
});
