// National-ID card photos cut out and stood upright — when they are filed, on HR's button, and in
// one run over every card already on file. End to end, against a fake card reader.
//
// What only a running server answers:
//   · the cut is the card's NEXT VERSION — the photo as it came stays version 1, and the history
//     says the new one was made automatically;
//   · a photo the reader cannot find a card in is left exactly as it is;
//   · the run walks every card once, skips the ones fixed before, hears a stop between cards,
//     carries on from where it stopped, and stops by itself when the reader goes down — or at
//     once, saying why, when the worker taking its jobs has no reader set up at all;
//   · the run is behind its own key: a reviewer can fix one card, not everybody's;
//   · a front and a back filed the wrong way round trade places, each with its own history.
//
// Every «photo» here is a few made-up bytes; the fake reader decides by what they say.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Express } from 'express';
import {
  NATIONAL_ID_CARD_AUTO_FIX_NOTE,
  nationalIdCardTag,
  platformPermissions,
  SettingKeys,
  type ApplicantDto,
  type CardAutoFixOverviewDto,
  type CardAutoFixRunDto,
  type FileDto,
  type NationalIdCardAutoFixDto,
  type NationalIdCardHistoryDto,
  type NationalIdCardSide,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import {
  getNationalIdOcrProvider,
  resetNationalIdOcrProvider,
  setNationalIdOcrProvider,
  type CardCutResult,
} from '../../src/modules/hr/recruitment/applicants/national-id-ocr';
import { cardAutoFixJobHandlers } from '../../src/modules/hr/recruitment/applicants/national-id-card-cut';
import { cardAutoFixRunService } from '../../src/modules/hr/recruitment/applicant-documents/card-auto-fix-run.service';
import { CardAutoFixRunModel } from '../../src/modules/hr/recruitment/applicant-documents/card-auto-fix-run.model';
import { resolveNationalIdCardCategoryId } from '../../src/modules/hr/recruitment/applicants/national-id-card.files';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { settingsService } from '../../src/platform/settings';
import { getStorageProvider } from '../../src/infrastructure/storage';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';
import { mutated } from './helpers/workflow-envelope';

const PASSWORD = 'Str0ng#Pass!';
const DOCS = '/api/v1/hr/applicant-documents';

let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken: string;
/** Holds `applicantDocument.review` and NOT `applicantDocument.fixAllCards`. */
let reviewerToken: string;
let reviewerId: string;
let cardCategoryId: string;

// ── The fake reader ───────────────────────────────────────────────────────────────────────────
/** Made-up bytes that begin like a JPEG: the «cut card» the fake reader hands back. */
const FAKE_CUT = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x10, 0x20, 0x30, 0x40, 0x50, 0x60]);
const INSIDE: [number, number][] = [
  [0.1, 0.15],
  [0.9, 0.15],
  [0.9, 0.85],
  [0.1, 0.85],
];
const WHOLE_PHOTO: [number, number][] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
type Cut = (image: Buffer, side: 'front' | 'back' | null) => Promise<CardCutResult>;
/** Finds a card in every photo but one that says «no-card»; turns it a quarter. */
const usual: Cut = (image, side) =>
  Promise.resolve(
    image.toString('latin1').includes('no-card')
      ? { status: 'notFound' }
      : {
          status: 'found',
          image: FAKE_CUT,
          side: side ?? 'front',
          turned: 90,
          corners: INSIDE,
          notWhole: false,
        },
  );
let cut: Cut = usual;
const asked: { photo: string; side: 'front' | 'back' | null }[] = [];

const data = <T>(res: request.Response): T => (res.body as { data: T }).data;

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-card-auto-fix-${String(Date.now())}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const account = async (email: string, roleId: string): Promise<string> => {
  const { user: created } = await userService.create(
    {
      email,
      firstName: { ar: 'مراجع', en: 'Reviewer' },
      lastName: { ar: 'البطاقات', en: 'Cards' },
      locale: 'en',
      organization: { branchId: null, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  const id = String(created._id);
  await userService.setPassword(id, PASSWORD, 'passwordReset');
  await userService.forceActivate(id);
  await rbacService.ensureAssignment(id, roleId, 'organization');
  return id;
};

const login = async (email: string): Promise<string> => {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
  expect(res.status, `login ${email}`).toBe(200);
  return data<{ accessToken: string }>(res).accessToken;
};

/** A card photo through the registration screen's own upload, before the applicant exists. */
const scan = async (photo: string): Promise<string> => {
  const res = await request(app)
    .post('/api/v1/hr/applicants/national-id-card/upload')
    .set('Authorization', `Bearer ${adminToken}`)
    .attach('file', Buffer.from(photo), { filename: `${photo}.jpg`, contentType: 'image/jpeg' });
  expect(res.status, `scan ${photo}`).toBe(201);
  return data<{ fileId: string }>(res).fileId;
};

const register = async (
  nationalId: string,
  phone: string,
  cards: { photo: string; side: NationalIdCardSide }[] = [],
): Promise<ApplicantDto> => {
  const sources = await request(app)
    .get('/api/v1/hr/applicant-sources')
    .query({ pageSize: 50 })
    .set('Authorization', `Bearer ${adminToken}`);
  const source = data<{ id: string; key: string }[]>(sources).find((s) => s.key === 'internalHr');
  if (source === undefined) throw new Error('source internalHr not seeded');
  const fileIds: string[] = [];
  for (const card of cards) fileIds.push(await scan(card.photo));
  const res = await request(app)
    .post('/api/v1/hr/applicants')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      sourceId: source.id,
      intakeChannel: 'internal',
      identity: { fullNameAr: 'متقدم تجريبي للاختبار', nationality: 'Egyptian', nationalId },
      contact: { primaryPhone: phone },
      ...(cards.length === 0
        ? {}
        : { nationalIdCardFileIds: fileIds, nationalIdCardSides: cards.map((c) => c.side) }),
    });
  expect(res.status, 'register applicant').toBe(201);
  return mutated<ApplicantDto>(res);
};

/** A card photo filed straight on the applicant, the way cards filed before this feature were. */
const fileOld = async (
  applicantId: string,
  photo: string,
  side: NationalIdCardSide | null,
): Promise<FileDto> => {
  let req = request(app)
    .post('/api/v1/platform/files')
    .set('Authorization', `Bearer ${adminToken}`)
    .field('moduleId', 'hr')
    .field('entityType', 'applicant')
    .field('entityId', applicantId)
    .field('categoryId', cardCategoryId);
  if (side !== null) req = req.field('tags', JSON.stringify([nationalIdCardTag(side)]));
  const res = await req.attach('file', Buffer.from(photo), {
    filename: `${photo}.jpg`,
    contentType: 'image/jpeg',
  });
  expect(res.status, `file ${photo}`).toBe(201);
  return data<FileDto>(res);
};

const history = async (
  applicantId: string,
  side: NationalIdCardSide,
): Promise<NationalIdCardHistoryDto> => {
  const res = await request(app)
    .get(`${DOCS}/${applicantId}/card/${side}/history`)
    .set('Authorization', `Bearer ${adminToken}`);
  expect(res.status, `history ${side}`).toBe(200);
  return data<NationalIdCardHistoryDto>(res);
};

const newest = (h: NationalIdCardHistoryDto) => {
  const top = [...h.versions].sort((a, b) => b.fileVersion - a.fileVersion)[0];
  if (top === undefined) throw new Error('a card with no version');
  return top;
};

const fixOne = (applicantId: string, side: string, token = reviewerToken): request.Test =>
  request(app)
    .post(`${DOCS}/${applicantId}/card/${side}/auto-fix`)
    .set('Authorization', `Bearer ${token}`);

const startRun = async (): Promise<CardAutoFixRunDto> => {
  const res = await request(app)
    .post(`${DOCS}/cards/auto-fix`)
    .set('Authorization', `Bearer ${adminToken}`);
  expect(res.status, 'start the run').toBe(200);
  return data<CardAutoFixRunDto>(res);
};

let a: ApplicantDto;
let b: ApplicantDto;
let c: ApplicantDto;

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();
  setNationalIdOcrProvider({
    id: 'fake-reader',
    available: true,
    extract: () => Promise.resolve({}),
    cutCard: (image, side) => {
      asked.push({ photo: image.toString('latin1'), side });
      return cut(image, side);
    },
  });

  const everything = [...platformPermissions, ...hrPermissions].map((p) => p.key);
  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    everything,
  );
  const adminId = await account('cards-admin@ecms.local', String(superAdmin._id));
  const reviewer = await rbacService.createRole(
    {
      name: { en: 'Card reviewer', ar: 'مراجع البطاقات' },
      permissionKeys: ['applicantDocument.view', 'applicantDocument.review', 'applicant.view'],
    },
    adminId,
  );
  reviewerId = await account('cards-reviewer@ecms.local', String(reviewer._id));

  const ctx: AuthContext = {
    userId: adminId,
    sessionId: 'seed',
    branchId: null,
    departmentId: null,
    sectionId: null,
    locale: 'en',
    permissions: { 'setting.edit': 'organization' },
    permissionVersion: 1,
    isPrivileged: true,
  };
  await settingsService.set(ctx, {
    key: SettingKeys.TotpEnforcedForPrivileged,
    scope: 'organization',
    value: false,
  });
  adminToken = await login('cards-admin@ecms.local');
  reviewerToken = await login('cards-reviewer@ecms.local');
  cardCategoryId = await resolveNationalIdCardCategoryId();
}, 300_000);

afterAll(async () => {
  resetNationalIdOcrProvider();
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

describe('a card filed with a new applicant is cut and stood upright by itself', () => {
  it('files the cut as the next version, the photo as it came staying the first', async () => {
    a = await register('29001011200001', '01000007001', [
      { photo: 'made-up-a-front', side: 'front' },
      { photo: 'made-up-a-back', side: 'back' },
      { photo: 'made-up-a-face', side: 'portrait' },
    ]);
    expect(asked).toContainEqual({ photo: 'made-up-a-front', side: 'front' });
    expect(asked).toContainEqual({ photo: 'made-up-a-back', side: 'back' });
    // The face cut from the card is not a card.
    expect(asked.some((q) => q.photo === 'made-up-a-face')).toBe(false);

    for (const side of ['front', 'back'] as const) {
      const h = await history(a.id, side);
      expect(h.versions, side).toHaveLength(2);
      const top = newest(h);
      expect(top.isCurrent).toBe(true);
      expect(top.note).toBe(NATIONAL_ID_CARD_AUTO_FIX_NOTE);
      expect(top.automatic).toBe(true);
      expect(top.byName).toBeNull();
      expect(h.versions.find((v) => v.fileVersion === 1)?.automatic).toBe(false);
    }
    expect((await history(a.id, 'portrait')).versions).toHaveLength(1);
  });

  it('leaves a photo it cannot find a card in exactly as it came', async () => {
    b = await register('29001011200002', '01000007002', [
      { photo: 'made-up-b-no-card', side: 'front' },
    ]);
    expect(asked).toContainEqual({ photo: 'made-up-b-no-card', side: 'front' });
    expect((await history(b.id, 'front')).versions).toHaveLength(1);
  });
});

describe('HR fixes one card with the button', () => {
  it('files the cut under the person who pressed it', async () => {
    cut = () =>
      Promise.resolve({
        status: 'found',
        image: FAKE_CUT,
        side: 'front',
        turned: 270,
        corners: INSIDE,
        notWhole: true,
      });
    try {
      const res = await fixOne(b.id, 'front');
      expect(res.status).toBe(200);
      const result = data<NationalIdCardAutoFixDto>(res);
      expect(result.outcome).toBe('fixed');
      expect(result.shows).toBe('front');
      expect(result.notWhole).toBe(true);
      const top = newest(result.history);
      expect(top.fileVersion).toBe(2);
      expect(top.automatic).toBe(true);
      expect(top.byUserId).toBe(reviewerId);
      expect(top.byName).toBe('مراجع البطاقات');
    } finally {
      cut = usual;
    }
  });

  it('changes nothing when the photo is already the card, upright', async () => {
    cut = () =>
      Promise.resolve({
        status: 'found',
        image: FAKE_CUT,
        side: 'front',
        turned: 0,
        corners: WHOLE_PHOTO,
        notWhole: false,
      });
    try {
      const res = await fixOne(b.id, 'front');
      expect(data<NationalIdCardAutoFixDto>(res).outcome).toBe('alreadyFine');
      expect((await history(b.id, 'front')).versions).toHaveLength(2);
    } finally {
      cut = usual;
    }
  });

  it('says so, and changes nothing, when the reader is down', async () => {
    cut = () => Promise.resolve({ status: 'unavailable' });
    try {
      const res = await fixOne(b.id, 'front');
      expect(data<NationalIdCardAutoFixDto>(res).outcome).toBe('unavailable');
      expect((await history(b.id, 'front')).versions).toHaveLength(2);
    } finally {
      cut = usual;
    }
  });

  it('refuses the face, and a card that is not on file', async () => {
    expect((await fixOne(a.id, 'portrait')).status).toBe(400);
    expect((await fixOne(b.id, 'back')).status).toBe(404);
  });

  /**
   * The button pressed while the automatic cut after filing is still running: the other one files
   * first, so this cut's photo is no longer the latest when it saves. It stands back — no error,
   * no extra version — instead of the «could not fix» HR saw.
   */
  it('stands back, without an error, when a newer version lands while it cuts', async () => {
    const before = newest(await history(b.id, 'front'));
    cut = async (image, side) => {
      const meanwhile = await request(app)
        .post(`/api/v1/platform/files/${before.fileId}/replace`)
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', Buffer.from('filed meanwhile'), {
          filename: 'meanwhile.jpg',
          contentType: 'image/jpeg',
        });
      expect(meanwhile.status, 'a version filed meanwhile').toBe(201);
      return usual(image, side);
    };
    try {
      const res = await fixOne(b.id, 'front');
      expect(res.status).toBe(200);
      expect(data<NationalIdCardAutoFixDto>(res).outcome).toBe('alreadyDone');
      expect((await history(b.id, 'front')).versions).toHaveLength(before.fileVersion + 1);
    } finally {
      cut = usual;
    }
  });
});

describe('«fix every ID card photo»', () => {
  it('is behind its own key, not the reviewer’s', async () => {
    for (const res of [
      await request(app)
        .get(`${DOCS}/cards/auto-fix`)
        .set('Authorization', `Bearer ${reviewerToken}`),
      await request(app)
        .post(`${DOCS}/cards/auto-fix`)
        .set('Authorization', `Bearer ${reviewerToken}`),
      await request(app)
        .post(`${DOCS}/cards/auto-fix/stop`)
        .set('Authorization', `Bearer ${reviewerToken}`),
    ]) {
      expect(res.status).toBe(403);
    }
  });

  it('walks every card once, fixing the old ones and skipping those fixed before', async () => {
    c = await register('29001011200003', '01000007003');
    await fileOld(c.id, 'made-up-c-front', 'front');
    await fileOld(c.id, 'made-up-c-no-card', null);
    await fileOld(c.id, 'made-up-c-face', 'portrait');

    const run = await startRun();
    // A front and back, B front, C front and the untagged one — never a face.
    expect(run).toMatchObject({
      status: 'done',
      total: 5,
      checked: 5,
      fixed: 1,
      alreadyDone: 3,
      notFound: 1,
      failed: 0,
    });
    const top = newest(await history(c.id, 'front'));
    expect(top.fileVersion).toBe(2);
    expect(top.automatic).toBe(true);
    expect(asked.some((q) => q.photo === 'made-up-c-face')).toBe(false);

    // Running it again changes nothing that was settled.
    const again = await startRun();
    expect(again.id).not.toBe(run.id);
    expect(again).toMatchObject({
      status: 'done',
      checked: 5,
      fixed: 0,
      alreadyDone: 4,
      notFound: 1,
    });
    expect((await history(c.id, 'front')).versions).toHaveLength(2);
  });

  it('hears a stop between cards, and carries on from there', async () => {
    const d = await register('29001011200004', '01000007004');
    await fileOld(d.id, 'made-up-d-front', 'front');
    await fileOld(d.id, 'made-up-d-back', 'back');

    // Stopped while the reader looks at C's untagged photo: D's cards come after it.
    cut = async (image, side) => {
      if (image.toString('latin1') === 'made-up-c-no-card') {
        const stopped = await request(app)
          .post(`${DOCS}/cards/auto-fix/stop`)
          .set('Authorization', `Bearer ${adminToken}`);
        expect(stopped.status).toBe(200);
      }
      return usual(image, side);
    };
    let stopped: CardAutoFixRunDto;
    try {
      stopped = await startRun();
    } finally {
      cut = usual;
    }
    expect(stopped).toMatchObject({
      status: 'stopped',
      stopReason: 'byUser',
      total: 7,
      checked: 5,
      fixed: 0,
    });
    expect((await history(d.id, 'front')).versions).toHaveLength(1);

    const resumed = await startRun();
    expect(resumed.id).toBe(stopped.id);
    expect(resumed).toMatchObject({
      status: 'done',
      stopReason: null,
      checked: 7,
      fixed: 2,
      alreadyDone: 4,
      notFound: 1,
    });
    expect((await history(d.id, 'back')).versions).toHaveLength(2);
  });

  it('stops by itself when the reader stops answering', async () => {
    cut = () => Promise.resolve({ status: 'unavailable' });
    let run: CardAutoFixRunDto;
    try {
      run = await startRun();
    } finally {
      cut = usual;
    }
    // The four fixed before are skipped without asking the reader; C's untagged photo is where it stops.
    expect(run).toMatchObject({
      status: 'stopped',
      stopReason: 'readerDown',
      checked: 4,
      failed: 0,
    });

    const overview = await request(app)
      .get(`${DOCS}/cards/auto-fix`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(overview.status).toBe(200);
    expect(data<CardAutoFixOverviewDto>(overview)).toMatchObject({
      available: true,
      cardImages: 7,
      lastRun: { id: run.id, status: 'stopped', stopReason: 'readerDown' },
    });

    const finished = await startRun();
    expect(finished).toMatchObject({ id: run.id, status: 'done', checked: 7 });
  });

  /**
   * Production after the merge: the app has `NATIONAL_ID_OCR_URL`, so the button starts a run; the
   * worker that takes the run's job has none. One process plays both here, so the reader is taken
   * away between the start and the job.
   */
  it('stops at once, and says why, when the worker has no reader set up', async () => {
    const created = await CardAutoFixRunModel.create({
      status: 'running',
      total: 7,
      startedBy: null,
      startedAt: new Date(),
      heartbeatAt: new Date(),
    });
    const runId = String(created._id);
    const askedBefore = asked.length;
    const wired = getNationalIdOcrProvider();
    resetNationalIdOcrProvider();
    try {
      await cardAutoFixRunService.runChunk(runId);
    } finally {
      setNationalIdOcrProvider(wired);
    }
    // Not one card was sent anywhere, nor counted as failed.
    expect(asked).toHaveLength(askedBefore);
    const overview = await request(app)
      .get(`${DOCS}/cards/auto-fix`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(data<CardAutoFixOverviewDto>(overview).lastRun).toMatchObject({
      id: runId,
      status: 'stopped',
      stopReason: 'readerNotSetUp',
      checked: 0,
      failed: 0,
    });

    // Once the worker is set up, «متابعة» carries the same run on to the end.
    const finished = await startRun();
    expect(finished).toMatchObject({ id: runId, status: 'done', stopReason: null, checked: 7 });
  });

  it('leaves a new card as it came, without trying again, when the worker has no reader', async () => {
    const before = await history(b.id, 'front');
    const askedBefore = asked.length;
    const job = cardAutoFixJobHandlers[0];
    if (job === undefined) throw new Error('no card cut job');
    const wired = getNationalIdOcrProvider();
    resetNationalIdOcrProvider();
    try {
      // Resolves: a throw would have the queue try again five times, and none of them could work.
      await expect(job.handler({ fileId: newest(before).fileId })).resolves.toBeUndefined();
    } finally {
      setNationalIdOcrProvider(wired);
    }
    expect(asked).toHaveLength(askedBefore);
    expect((await history(b.id, 'front')).versions).toHaveLength(before.versions.length);
  });
});

// Last in the file: these applicants' cards would change the run's counts above.
describe('the holder’s portrait is cut from the front, where it is printed', () => {
  /** Made-up bytes that begin like a JPEG: the «portrait» the fake reader cuts from a front. */
  const FACE = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x46, 0x41, 0x43, 0x45]);
  const withFace: Cut = async (image, side) => {
    const found = await usual(image, side);
    return found.status === 'found' && found.side === 'front'
      ? { ...found, portrait: FACE }
      : found;
  };

  it('files one for a card saved without being read', async () => {
    cut = withFace;
    try {
      const p = await register('29001011200011', '01000007011', [
        { photo: 'made-up-p-front', side: 'front' },
        { photo: 'made-up-p-back', side: 'back' },
      ]);
      const h = await history(p.id, 'portrait');
      expect(h.versions).toHaveLength(1);
      expect(h.versions[0]?.isCurrent).toBe(true);
    } finally {
      cut = usual;
    }
  });

  it('files the cut after the read’s own portrait, which stays in the history', async () => {
    cut = withFace;
    try {
      const q = await register('29001011200012', '01000007012', [
        { photo: 'made-up-q-front', side: 'front' },
        { photo: 'made-up-q-face', side: 'portrait' },
      ]);
      const h = await history(q.id, 'portrait');
      expect(h.versions).toHaveLength(2);
      expect(newest(h).automatic).toBe(true);
      expect(h.versions.find((v) => v.fileVersion === 1)?.automatic).toBe(false);
      // One portrait on file, not the read's beside the cut's.
      const faces = await request(app)
        .get(`/api/v1/hr/applicants/${q.id}/attachments`)
        .set('Authorization', `Bearer ${adminToken}`);
      const tagged = data<FileDto[]>(faces).filter((f) =>
        f.tags.includes(nationalIdCardTag('portrait')),
      );
      expect(tagged).toHaveLength(1);
    } finally {
      cut = usual;
    }
  });

  it('leaves alone a portrait HR filed themselves', async () => {
    const r = await register('29001011200013', '01000007013', [
      { photo: 'made-up-r-front', side: 'front' },
      { photo: 'made-up-r-face', side: 'portrait' },
    ]);
    const read = newest(await history(r.id, 'portrait'));
    const byHr = await request(app)
      .post(`/api/v1/platform/files/${read.fileId}/replace`)
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', Buffer.from('made-up face chosen by HR'), {
        filename: 'face.jpg',
        contentType: 'image/jpeg',
      });
    expect(byHr.status, 'HR files its own portrait').toBe(201);

    cut = withFace;
    try {
      const res = await fixOne(r.id, 'front');
      expect(data<NationalIdCardAutoFixDto>(res).outcome).toBe('fixed');
      const h = await history(r.id, 'portrait');
      expect(h.versions).toHaveLength(2);
      expect(newest(h).automatic).toBe(false);
    } finally {
      cut = usual;
    }
  });

  // The security check's «بيانات ناقصة» uploads the card of someone who has none this way.
  it('cuts a card HR uploads for someone with none, and files the face from it', async () => {
    const s = await register('29001011200014', '01000007014');
    cut = withFace;
    try {
      const res = await request(app)
        .post(`${DOCS}/${s.id}/card/front`)
        .set('Authorization', `Bearer ${reviewerToken}`)
        .attach('file', Buffer.from('made-up-s-front'), {
          filename: 'front.jpg',
          contentType: 'image/jpeg',
        });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(asked).toContainEqual({ photo: 'made-up-s-front', side: 'front' });

      const front = await history(s.id, 'front');
      expect(front.versions).toHaveLength(2);
      expect(newest(front).automatic).toBe(true);
      expect(front.versions.find((v) => v.fileVersion === 1)?.automatic).toBe(false);
      expect((await history(s.id, 'portrait')).versions).toHaveLength(1);
    } finally {
      cut = usual;
    }
  });
});

describe('a front and a back filed the wrong way round trade places', () => {
  const swap = (
    applicantId: string,
    frontFileId: string,
    backFileId: string,
    token = reviewerToken,
  ): request.Test =>
    request(app)
      .post(`${DOCS}/${applicantId}/card/swap`)
      .set('Authorization', `Bearer ${token}`)
      .send({ frontFileId, backFileId });

  /** The card images on the applicant's file now, by the side they are tagged with. */
  const onFile = async (applicantId: string): Promise<Record<NationalIdCardSide, FileDto[]>> => {
    const res = await request(app)
      .get(`/api/v1/hr/applicants/${applicantId}/attachments`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const tagged = (side: NationalIdCardSide): FileDto[] =>
      data<FileDto[]>(res).filter((f) => f.tags.includes(nationalIdCardTag(side)));
    return { front: tagged('front'), back: tagged('back'), portrait: tagged('portrait') };
  };

  /** The sides the applicant's history names for the card changes that carry this note. */
  const onTimeline = async (applicantId: string, note: string): Promise<unknown[]> => {
    const res = await request(app)
      .get(`/api/v1/hr/applicants/${applicantId}/timeline`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    return data<{ type: string; note: string | null; metadata: { side?: string } }[]>(res)
      .filter((e) => e.type === 'idCardReplaced' && e.note === note)
      .map((e) => e.metadata.side);
  };
  const swapsOnTimeline = async (applicantId: string): Promise<number> =>
    (await onTimeline(applicantId, 'تبديل الوجه والظهر')).length;

  /** HR turns one picture by hand, in an editor that was opened on `fileId`. */
  const turn = (
    applicantId: string,
    side: NationalIdCardSide,
    note: string,
    fileId: string,
  ): request.Test =>
    request(app)
      .post(`${DOCS}/${applicantId}/card/${side}/edit`)
      .set('Authorization', `Bearer ${reviewerToken}`)
      .field('note', note)
      .field('fileId', fileId)
      .attach('file', Buffer.from('made-up-turned'), {
        filename: 'turned.jpg',
        contentType: 'image/jpeg',
      });

  const both = async (nationalId: string, phone: string): Promise<ApplicantDto> =>
    register(nationalId, phone, [
      { photo: 'made-up-the-back', side: 'front' },
      { photo: 'made-up-the-front', side: 'back' },
      { photo: 'made-up-the-face', side: 'portrait' },
    ]);

  it('moves each picture, with its whole history, to the other side', async () => {
    const who = await both('29001011200021', '01000007021');
    const [front, back, face] = [
      await history(who.id, 'front'),
      await history(who.id, 'back'),
      await history(who.id, 'portrait'),
    ];
    // Both were cut after filing: two versions each, and all of them have to move.
    expect(front.versions).toHaveLength(2);
    expect(back.versions).toHaveLength(2);

    const res = await swap(who.id, newest(front).fileId, newest(back).fileId);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(data<{ swapped: boolean }>(res).swapped).toBe(true);

    expect((await history(who.id, 'front')).versions).toEqual(back.versions);
    expect((await history(who.id, 'back')).versions).toEqual(front.versions);
    expect((await history(who.id, 'portrait')).versions).toEqual(face.versions);

    const now = await onFile(who.id);
    expect(now.front.map((f) => f.id)).toEqual([newest(back).fileId]);
    expect(now.back.map((f) => f.id)).toEqual([newest(front).fileId]);
    expect(now.front[0]?.displayName).toBe('متقدم تجريبي للاختبار — بطاقة الرقم القومي (الوجه)');
    expect(now.back[0]?.displayName).toBe('متقدم تجريبي للاختبار — بطاقة الرقم القومي (الظهر)');
    expect(await swapsOnTimeline(who.id)).toBe(1);
  });

  it('is not undone by a second press, and can be undone on purpose', async () => {
    const who = await both('29001011200022', '01000007022');
    const wasFront = newest(await history(who.id, 'front')).fileId;
    const wasBack = newest(await history(who.id, 'back')).fileId;

    const presses = await Promise.all([
      swap(who.id, wasFront, wasBack),
      swap(who.id, wasFront, wasBack),
    ]);
    expect(presses.map((r) => r.status)).toEqual([200, 200]);
    // One of the two did it; the other found it done.
    expect(presses.filter((r) => data<{ swapped: boolean }>(r).swapped)).toHaveLength(1);
    const again = await swap(who.id, wasFront, wasBack);
    expect(data<{ swapped: boolean }>(again).swapped).toBe(false);
    expect((await onFile(who.id)).front.map((f) => f.id)).toEqual([wasBack]);
    expect(await swapsOnTimeline(who.id)).toBe(1);

    // The screen now shows them the other way round, and so does what it sends.
    expect(data<{ swapped: boolean }>(await swap(who.id, wasBack, wasFront)).swapped).toBe(true);
    expect((await onFile(who.id)).front.map((f) => f.id)).toEqual([wasFront]);
    expect(await swapsOnTimeline(who.id)).toBe(2);
  });

  it('leaves every later change of either side on the applicant’s history', async () => {
    const who = await both('29001011200026', '01000007026');
    const wasFront = newest(await history(who.id, 'front')).fileId;
    const wasBack = newest(await history(who.id, 'back')).fileId;
    // The front's third version, then the other picture's third version once it is the front.
    expect((await turn(who.id, 'front', 'تدوير قبل التبديل', wasFront)).status).toBe(200);
    expect((await swap(who.id, wasFront, wasBack)).status).toBe(200);
    expect((await turn(who.id, 'front', 'تدوير بعد التبديل', wasBack)).status).toBe(200);
    expect(newest(await history(who.id, 'front')).fileVersion).toBe(3);
    expect(await onTimeline(who.id, 'تدوير قبل التبديل')).toEqual(['front']);
    expect(await onTimeline(who.id, 'تدوير بعد التبديل')).toEqual(['front']);
  });

  it('files an edit on the picture it was made on, though it changed sides meanwhile', async () => {
    const who = await both('29001011200027', '01000007027');
    const wasFront = newest(await history(who.id, 'front')).fileId;
    const wasBack = newest(await history(who.id, 'back')).fileId;
    // The editor was opened on the front; the sides trade; then the edit is saved.
    expect((await swap(who.id, wasFront, wasBack)).status).toBe(200);
    const saved = await turn(who.id, 'front', 'تدوير متأخر', wasFront);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(data<NationalIdCardHistoryDto>(saved).side).toBe('back');
    expect(newest(await history(who.id, 'back')).note).toBe('تدوير متأخر');
    expect(newest(await history(who.id, 'front')).fileId).toBe(wasBack);
    expect(await onTimeline(who.id, 'تدوير متأخر')).toEqual(['back']);
    // Another applicant's picture is no picture of this card.
    expect((await turn(a.id, 'front', 'تدوير', wasFront)).status).toBe(400);
  });

  it('holds when a new version is being saved at that moment', async () => {
    const who = await both('29001011200023', '01000007023');
    const wasFront = newest(await history(who.id, 'front')).fileId;
    const wasBack = newest(await history(who.id, 'back')).fileId;
    const storage = getStorageProvider();
    const put = storage.put.bind(storage);
    // The bytes of the front's next version are on their way to the store when the sides trade.
    const spy = vi.spyOn(storage, 'put').mockImplementationOnce(async (...args) => {
      expect((await swap(who.id, wasFront, wasBack)).status).toBe(200);
      return put(...args);
    });
    try {
      expect((await fixOne(who.id, 'front')).status).toBe(200);
    } finally {
      spy.mockRestore();
    }
    const now = await onFile(who.id);
    expect(now.front.map((f) => f.id)).toEqual([wasBack]);
    expect(now.back).toHaveLength(1);
    expect(now.back[0]?.fileVersion).toBe(3);
  });

  it('is not for somebody who may only look at the card', async () => {
    const who = await both('29001011200028', '01000007028');
    const front = newest(await history(who.id, 'front')).fileId;
    const back = newest(await history(who.id, 'back')).fileId;
    const looks = await rbacService.createRole(
      {
        name: { en: 'Card viewer', ar: 'مطلع على البطاقات' },
        permissionKeys: ['applicantDocument.view', 'applicant.view'],
      },
      reviewerId,
    );
    await account('cards-viewer@ecms.local', String(looks._id));
    expect((await swap(who.id, front, back, await login('cards-viewer@ecms.local'))).status).toBe(
      403,
    );
    expect((await onFile(who.id)).front.map((f) => f.id)).toEqual([front]);
  });

  it('refuses anything but the front and the back of this applicant’s card', async () => {
    const who = await both('29001011200024', '01000007024');
    const other = await both('29001011200025', '01000007025');
    const front = newest(await history(who.id, 'front')).fileId;
    const back = newest(await history(who.id, 'back')).fileId;
    const face = newest(await history(who.id, 'portrait')).fileId;
    const othersBack = newest(await history(other.id, 'back')).fileId;

    expect((await swap(who.id, front, face)).status).toBe(400);
    expect((await swap(who.id, front, front)).status).toBe(400);
    expect((await swap(who.id, front, othersBack)).status).toBe(400);
    expect((await swap(who.id, front, 'f'.repeat(24))).status).toBe(404);
    expect((await onFile(who.id)).front.map((f) => f.id)).toEqual([front]);
    expect((await onFile(who.id)).back.map((f) => f.id)).toEqual([back]);
    expect((await onFile(other.id)).back.map((f) => f.id)).toEqual([othersBack]);
  });
});
