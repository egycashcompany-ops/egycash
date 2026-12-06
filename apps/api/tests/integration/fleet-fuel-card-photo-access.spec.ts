// The card photo shows the PIN on its sticker (6d): the FULL photo opens only for a holder of
// `fleetFuelCard.reveal` — on the cards' endpoint AND on the platform's own file endpoints — and every
// reader of the cards sees a small blurred thumbnail: its own Files entity, never a file on disk (the
// go-live photos' thumbnails were moved into Files once, in production). A thumbnail is checked from
// its header; a bad one writes nothing. Every photo here is a JPEG made in the test.
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import {
  ErrorCodes,
  FLEET_FUEL_CARD_THUMB_MAX_BYTES,
  type FleetFuelCardDto,
} from '@ecms/contracts';
import type * as RepairDefinitionModule from '../../src/modules/fleet/fuel-cards/number-repair/number-repair-definition';
import { FileModel } from '../../src/platform/files/file.model';
import { FleetFuelCardModel } from '../../src/modules/fleet/fuel-cards/fuel-card.model';
import { generatedJpeg } from './helpers/generated-jpeg';
import { SYNTHETIC_REPAIR, afterNumberOf, goLiveOf } from './helpers/fuel-number-repair-synthetic';
import {
  CARDS,
  REPAIR,
  auth,
  cardOnCar,
  data,
  failure,
  useNumberRepairWorld,
  world,
} from './helpers/fuel-number-repair-world';

// The real definition names no card: the repair here is the synthetic one.
vi.mock(
  '../../src/modules/fleet/fuel-cards/number-repair/number-repair-definition',
  async (importOriginal) => {
    const actual = await importOriginal<typeof RepairDefinitionModule>();
    const synthetic = await import('./helpers/fuel-number-repair-synthetic');
    return { ...actual, REPAIR_DEFINITION: synthetic.SYNTHETIC_REPAIR };
  },
);

useNumberRepairWorld('photo-access');
const { tokens } = world;

/** A full photo of the card holding `number` — made in the test, its bytes its own. */
const photoOf = (number: string): Buffer => generatedJpeg(1600, 1000, `photo-${number}`, 4_000);
/** A small thumbnail of that photo, as the browser makes one. */
const thumbOf = (number: string): Buffer => generatedJpeg(160, 97, `thumb-${number}`);
const n901 = { before: goLiveOf('901').number, after: afterNumberOf('901') };

const image = (id: string, token: string, path = 'image') =>
  request(world.app)
    .get(`${CARDS}/${id}/${path}`)
    .set(...auth(token))
    .buffer(true)
    .parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => done(null, Buffer.concat(chunks)));
    });
const upload = (id: string, photo: Buffer, name: string, thumb?: Buffer, token = tokens.boss) => {
  const req = request(world.app)
    .post(`${CARDS}/${id}/image`)
    .set(...auth(token))
    .attach('file', photo, { filename: name, contentType: 'image/jpeg' });
  return thumb === undefined
    ? req
    : req.attach('thumb', thumb, { filename: 'thumb.jpg', contentType: 'image/jpeg' });
};
const download = (fileId: string, token: string) =>
  request(world.app)
    .get(`/api/v1/platform/files/${fileId}/download`)
    .set(...auth(token));
const live = async (id: string) =>
  (await FleetFuelCardModel.findById(id).lean().exec()) as {
    image: { fileId: unknown; thumb?: { fileId: unknown } | null } | null;
  };

describe('the go-live photo', () => {
  it('has no thumbnail until its own Files entity exists — no folder is read; the reveal grant opens the photo', async () => {
    const card = await cardOnCar('901');
    const id = String(card._id);
    const view = async () =>
      data<FleetFuelCardDto>(
        await request(world.app)
          .get(`${CARDS}/${id}`)
          .set(...auth(tokens.viewer)),
      );
    // A go-live photo (its file name a card number, its go-live size) with no thumbnail of its own.
    expect(card.image?.fileName).toBe(`${n901.before}.jpg`);
    expect((await view()).imageThumb).toBe(false);
    expect((await image(id, tokens.viewer, 'image/thumb')).status).toBe(404);
    expect((await image(id, tokens.viewer)).status).toBe(403);

    // Its thumbnail moved into Files (what security P0 did for every go-live card in production):
    // from then on every reader of the cards sees it.
    const small = thumbOf(n901.before);
    const moved = await request(world.app)
      .post(`${CARDS}/${id}/image/thumb`)
      .set(...auth(tokens.boss))
      .attach('thumb', small, { filename: 'thumb.jpg', contentType: 'image/jpeg' });
    expect(moved.status, moved.text).toBe(200);
    expect((await view()).imageThumb).toBe(true);
    const thumb = await image(id, tokens.viewer, 'image/thumb');
    expect([thumb.status, thumb.headers['content-type'], thumb.headers['cache-control']]).toEqual([
      200,
      'image/jpeg',
      'private, no-store',
    ]);
    expect((thumb.body as Buffer).equals(small)).toBe(true);
    expect((await image(id, tokens.viewer)).status).toBe(403);
  });

  it('a card moved by the repair serves the thumbnail of its NEW number', async () => {
    // Each C4 card's go-live photo has its thumbnail in Files, as in production.
    for (const r of SYNTHETIC_REPAIR.records.filter((x) => x.unit === 'C4')) {
      const card = await cardOnCar(r.car);
      const res = await request(world.app)
        .post(`${CARDS}/${String(card._id)}/image/thumb`)
        .set(...auth(tokens.boss))
        .attach('thumb', thumbOf(card.number), {
          filename: 'thumb.jpg',
          contentType: 'image/jpeg',
        });
      expect(res.status, res.text).toBe(200);
    }
    const res = await request(world.app)
      .post(`${REPAIR}/execute`)
      .set(...auth(tokens.executor))
      .send({ reviewed: true, units: ['C4'] });
    expect(res.status, res.text).toBe(200);
    const card = await cardOnCar('901');
    const thumb = await image(String(card._id), tokens.viewer, 'image/thumb');
    expect(thumb.status).toBe(200);
    expect((thumb.body as Buffer).equals(thumbOf(n901.after))).toBe(true);
  });
});

describe('an uploaded photo', () => {
  it('is stored with its thumbnail; the photo answers only to the reveal grant, here and on /files', async () => {
    const card = await cardOnCar('902');
    const id = String(card._id);
    await FleetFuelCardModel.updateOne({ _id: card._id }, { $set: { image: null } }).exec();
    const smallThumb = thumbOf(n901.before);
    const res = await upload(id, photoOf(n901.after), 'new.jpg', smallThumb);
    expect(res.status, res.text).toBe(200);
    expect(data<FleetFuelCardDto>(res)).toMatchObject({
      imageThumb: true,
      image: { fileName: 'new.jpg' },
    });
    const doc = await live(id);
    const photoId = String(doc.image?.fileId);
    const thumbId = String(doc.image?.thumb?.fileId);

    expect((await image(id, tokens.viewer)).status).toBe(403);
    const full = await image(id, tokens.revealer);
    expect(full.status).toBe(200);
    expect((full.body as Buffer).equals(photoOf(n901.after))).toBe(true);
    const thumb = await image(id, tokens.viewer, 'image/thumb');
    expect([thumb.status, (thumb.body as Buffer).equals(smallThumb)]).toEqual([200, true]);

    // The platform's file endpoints ask the same: the photo needs `reveal` (404 — it is not there
    // for this reader), its thumbnail the cards' view grant.
    expect((await download(photoId, tokens.filesViewer)).status).toBe(404);
    // Allowed: redirected to the signed capability URL.
    expect((await download(photoId, tokens.boss)).status).toBe(302);
    expect((await download(thumbId, tokens.filesViewer)).status).toBe(302);
    expect((await download(thumbId, tokens.stranger)).status).not.toBe(302);
  });

  it('a thumbnail that is not small, or not an image, is refused — nothing written', async () => {
    const card = await cardOnCar('903');
    const id = String(card._id);
    const files = await FileModel.countDocuments({});
    for (const [thumb, code] of [
      // A full-size photo sent as its thumbnail.
      [generatedJpeg(1600, 1000, 'full', FLEET_FUEL_CARD_THUMB_MAX_BYTES), 'BYTES'],
      [generatedJpeg(1600, 1000, 'full'), 'SIZE'],
      [Buffer.from('not an image at all'), 'TYPE'],
    ] as const) {
      const res = await upload(id, photoOf(n901.after), 'new.jpg', thumb);
      expect([res.status, failure(res).code, failure(res).details?.[0]?.code]).toEqual([
        422,
        ErrorCodes.FLEET_FUEL_CARD_THUMB_INVALID,
        code,
      ]);
    }
    expect(await FileModel.countDocuments({})).toBe(files);
    expect((await cardOnCar('903')).__v).toBe(card.__v);
  });

  it('a new photo drops the old thumbnail; deleting the photo takes its thumbnail too', async () => {
    const card = await cardOnCar('911');
    const id = String(card._id);
    await FleetFuelCardModel.updateOne({ _id: card._id }, { $set: { image: null } }).exec();
    const first = await upload(id, photoOf(n901.after), 'one.jpg', thumbOf(n901.after));
    expect(first.status, first.text).toBe(200);
    const oldThumb = String((await live(id)).image?.thumb?.fileId);

    const second = await upload(id, photoOf(n901.before), 'two.jpg');
    expect(second.status, second.text).toBe(200);
    expect(data<FleetFuelCardDto>(second).imageThumb).toBe(false);
    expect((await live(id)).image?.thumb ?? null).toBeNull();
    expect((await FileModel.findById(oldThumb).lean().exec())?.isDeleted).toBe(true);
    expect((await image(id, tokens.viewer, 'image/thumb')).status).toBe(404);

    const third = await upload(id, photoOf(n901.before), 'three.jpg', thumbOf(n901.before));
    expect(third.status).toBe(200);
    const thumbId = String((await live(id)).image?.thumb?.fileId);
    const removed = await request(world.app)
      .delete(`${CARDS}/${id}/image`)
      .set(...auth(tokens.boss));
    expect(removed.status).toBe(200);
    expect((await FileModel.findById(thumbId).lean().exec())?.isDeleted).toBe(true);
    expect((await image(id, tokens.viewer, 'image/thumb')).status).toBe(404);
  });

  it('the back-fill of a photo uploaded without one needs edit AND reveal', async () => {
    const card = await cardOnCar('912');
    const id = String(card._id);
    await FleetFuelCardModel.updateOne({ _id: card._id }, { $set: { image: null } }).exec();
    expect((await upload(id, photoOf(n901.after), 'old.jpg')).status).toBe(200);
    expect((await image(id, tokens.viewer, 'image/thumb')).status).toBe(404);

    const backfill = (token: string, thumb: Buffer) =>
      request(world.app)
        .post(`${CARDS}/${id}/image/thumb`)
        .set(...auth(token))
        .attach('thumb', thumb, { filename: 'thumb.jpg', contentType: 'image/jpeg' });
    const small = thumbOf(n901.after);
    expect((await backfill(tokens.editor, small)).status).toBe(403);
    expect((await backfill(tokens.revealer, small)).status).toBe(403);
    const missing = await request(world.app)
      .post(`${CARDS}/${id}/image/thumb`)
      .set(...auth(tokens.boss));
    expect([missing.status, failure(missing).details?.[0]?.code]).toEqual([422, 'REQUIRED']);
    const done = await backfill(tokens.boss, small);
    expect(done.status, done.text).toBe(200);
    expect(data<FleetFuelCardDto>(done).imageThumb).toBe(true);
    const thumb = await image(id, tokens.viewer, 'image/thumb');
    expect([thumb.status, (thumb.body as Buffer).equals(small)]).toEqual([200, true]);
  });
});

describe('a photo moved by the repair', () => {
  it('its Files rows follow it — the card that shows it now answers for it, whatever becomes of the old one', async () => {
    // Photos (and thumbnails) uploaded on the three C4 cards, each of its own number.
    const c4 = SYNTHETIC_REPAIR.records.filter((r) => r.unit === 'C4');
    const fileOf = new Map<string, { photo: string; thumb: string }>();
    for (const r of c4) {
      const card = await cardOnCar(r.car);
      const number = goLiveOf(r.car).number;
      await FleetFuelCardModel.updateOne({ _id: card._id }, { $set: { image: null } }).exec();
      const res = await upload(String(card._id), photoOf(number), `${number}.jpg`, thumbOf(number));
      expect(res.status, res.text).toBe(200);
      const doc = await live(String(card._id));
      fileOf.set(number, {
        photo: String(doc.image?.fileId),
        thumb: String(doc.image?.thumb?.fileId),
      });
    }
    const executed = await request(world.app)
      .post(`${REPAIR}/execute`)
      .set(...auth(tokens.executor))
      .send({ reviewed: true, units: ['C4'] });
    expect(executed.status, executed.text).toBe(200);
    expect(data<{ executed: string[] }>(executed).executed).toEqual(['C4']);

    // Car 901 shows the photo of its right number, which came from car 903's card.
    const card901 = await cardOnCar('901');
    const id901 = String(card901._id);
    const moved = fileOf.get(n901.after) as { photo: string; thumb: string };
    expect(String(card901.image?.fileId)).toBe(moved.photo);
    for (const fileId of [moved.photo, moved.thumb]) {
      const row = await FileModel.findById(fileId).lean().exec();
      expect(row?.entityRef.entityId).toBe(id901);
    }

    // Car 903's card is deleted (the car leaves the fleet): 901's photo is still 901's.
    const card903 = await cardOnCar('903');
    await FleetFuelCardModel.updateOne({ _id: card903._id }, { $set: { isDeleted: true } }).exec();
    const full = await image(id901, tokens.revealer);
    expect([full.status, (full.body as Buffer).equals(photoOf(n901.after))]).toEqual([200, true]);
    expect((await image(id901, tokens.viewer, 'image/thumb')).status).toBe(200);
    expect((await download(moved.photo, tokens.boss)).status).toBe(302);
    // The Files listing files it under 901.
    const listed = await request(world.app)
      .get('/api/v1/platform/files')
      .query({ moduleId: 'fleet', entityType: 'fuelCard', entityId: id901 })
      .set(...auth(tokens.boss));
    expect(listed.status, listed.text).toBe(200);
    expect(data<{ id: string }[]>(listed).map((file) => file.id)).toEqual([moved.photo]);
    // …and it can be replaced on 901 — the write is asked of 901, not of the deleted card.
    const replaced = await upload(id901, photoOf(n901.after), 'clearer.jpg');
    expect(replaced.status, replaced.text).toBe(200);
    const newest = await FileModel.findById((await live(id901)).image?.fileId)
      .lean()
      .exec();
    expect([newest?.entityRef.entityId, newest?.fileVersion]).toEqual([id901, 2]);
  });
});
