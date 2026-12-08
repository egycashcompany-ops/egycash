// The intake form's admin page, from a database that has never seen it.
//
// This suite exists because the feature shipped with no test at all and was broken from the first
// commit: the form document is created on first read, and the creation named its author with the
// string 'system'. `by` is written as an ObjectId, so the conversion threw, the read answered 500,
// and — because the throw happened BEFORE the insert — the document was never created. Every visit
// failed the same way, forever. The page showed "تعذّر التحميل / Unexpected error".
//
// So the first assertion here is the one nobody made: open it on a fresh install and see a form.
// The public path is exercised too, because it carried the identical placeholder one call deeper,
// in the context a candidate's submission runs under.
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Express } from 'express';
import {
  platformPermissions,
  SettingKeys,
  type RecruitmentFormDto,
  type RecruitmentFormSubmissionDto,
} from '@ecms/contracts';
import { bootPlatform } from '../../src/platform/kernel/bootstrap';
import { buildApp } from '../../src/app';
import { moduleManifests } from '../../src/modules';
import { hrPermissions } from '../../src/modules/hr/hr.module';
import { rbacService } from '../../src/platform/rbac';
import { userService } from '../../src/platform/users';
import { branchService } from '../../src/platform/organization';
import { settingsService } from '../../src/platform/settings';
import { getCache } from '../../src/infrastructure/redis/cache';
import { disconnectMongo } from '../../src/infrastructure/database/mongo';
import { type AuthContext } from '../../src/shared/types';
import {
  resetNationalIdOcrProvider,
  setNationalIdOcrProvider,
} from '../../src/modules/hr/recruitment/applicants/national-id-ocr';
import { nextNationalId } from './helpers/national-id';
import { mutated } from './helpers/workflow-envelope';

const PASSWORD = 'Str0ng#Pass!';
/** A one-pixel PNG — small, real, and the right MIME for a slot that takes a photograph. */
const ONE_PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
let replSet: MongoMemoryReplSet | null = null;
let app: Express;
let adminToken: string;
/** `applicant.view` at BRANCH scope, standing in a branch — a real recruiter, not a super-admin. */
let recruiterToken = '';
/** A candidate already PLACED in a different branch, who must stay invisible to that recruiter. */
let otherBranchCode = '';

const resolveMongoUri = async (): Promise<string> => {
  const external = process.env.MONGO_TEST_URI;
  const dbName = `ecms-hr-recruitment-form-test-${Date.now()}`;
  if (external !== undefined && external !== '') {
    const url = new URL(external);
    url.pathname = `/${dbName}`;
    return url.toString();
  }
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet.getUri(dbName);
};

const mkUser = async (email: string, branchId: string | null = null): Promise<string> => {
  const { user } = await userService.create(
    {
      email,
      firstName: { ar: 'م', en: 'T' },
      lastName: { ar: 'م', en: 'T' },
      locale: 'en',
      organization: { branchId, departmentId: null, sectionId: null, jobTitleId: null },
    },
    null,
  );
  await userService.setPassword(String(user._id), PASSWORD, 'passwordReset');
  await userService.forceActivate(String(user._id));
  return String(user._id);
};

const getForm = async (): Promise<{ status: number; body: { data?: RecruitmentFormDto } }> => {
  const res = await request(app)
    .get('/api/v1/hr/recruitment-form')
    .set('Authorization', `Bearer ${adminToken}`);
  return { status: res.status, body: res.body as { data?: RecruitmentFormDto } };
};

const getSource = async (key: string): Promise<{ id: string; kind: string }> => {
  const res = await request(app)
    .get('/api/v1/hr/applicant-sources')
    .query({ pageSize: 50 })
    .set('Authorization', `Bearer ${adminToken}`);
  const found = (res.body as { data: { id: string; key: string; kind: string }[] }).data.find(
    (s) => s.key === key,
  );
  if (found === undefined) throw new Error(`${key} source not seeded`);
  return { id: found.id, kind: found.kind };
};

const sourceId = async (key: string): Promise<string> => (await getSource(key)).id;

beforeAll(async () => {
  await bootPlatform({ mongoUri: await resolveMongoUri(), modules: moduleManifests });
  app = buildApp();

  const superAdmin = await rbacService.ensureSystemRole(
    'super-admin',
    { en: 'Super Admin', ar: 'مدير النظام الأعلى' },
    [...platformPermissions, ...hrPermissions].map((p) => p.key),
  );
  const adminId = await mkUser('admin@ecms.local');
  await rbacService.ensureAssignment(adminId, String(superAdmin._id), 'organization');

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

  const login = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'admin@ecms.local', password: PASSWORD });
  expect(login.status).toBe(200);
  adminToken = (login.body as { data: { accessToken: string } }).data.accessToken;

  // THE READER THIS SUITE WAS MISSING. Every HR-side assertion above `adminToken` makes is made by
  // an organization-scoped super-admin, who sees every row whatever branch it is filed in. A real
  // recruiter is scoped to one branch, and that is the reader a web application was invisible to.
  const own = await branchService.create(
    { code: 'APLY', name: { ar: 'فرع التقديم', en: 'Apply Branch' } },
    adminId,
  );
  const other = await branchService.create(
    { code: 'OTHR', name: { ar: 'فرع آخر', en: 'Other Branch' } },
    adminId,
  );
  const recruiter = await rbacService.createRole(
    { name: { ar: 'مسؤول التعيين', en: 'Recruiter' }, permissionKeys: ['applicant.view'] },
    adminId,
  );
  const recruiterId = await mkUser('recruiter@ecms.local', String(own._id));
  await rbacService.ensureAssignment(recruiterId, String(recruiter._id), 'branch');
  const recruiterLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'recruiter@ecms.local', password: PASSWORD });
  expect(recruiterLogin.status).toBe(200);
  recruiterToken = (recruiterLogin.body as { data: { accessToken: string } }).data.accessToken;

  // And one candidate who IS placed, in the OTHER branch. The fix must not reach them.
  const placed = await request(app)
    .post('/api/v1/hr/applicants')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({
      intakeChannel: 'internal',
      identity: { nationalId: nextNationalId(), fullNameAr: 'مرشح الفرع الآخر', nationality: 'Egyptian' },
      contact: { primaryPhone: '01000000011' },
      branchId: String(other._id),
      placement: { branchId: String(other._id) },
    });
  expect(placed.status, JSON.stringify(placed.body)).toBe(201);
  // A recruitment MUTATION answers with the workflow envelope (I6), so the applicant is at
  // `data.data`, not `data`. Reading it one level too shallow left this `undefined`, which made the
  // «another branch's placed candidate» assertions below pass without testing anything — the exact
  // reassurance they exist to give. Asserted non-empty here so it can never go quiet again.
  otherBranchCode = mutated<{ code: string }>(placed).code;
  expect(otherBranchCode, 'the placed candidate must have a code to be looked for').toBeTruthy();
}, 120_000);

afterAll(async () => {
  await disconnectMongo();
  if (replSet !== null) await replSet.stop();
});

beforeEach(async () => {
  // The public endpoints are rate-limited per IP; every test here shares one.
  await getCache().delByPrefix('rl:');
});

describe('the application form page', () => {
  it('loads on an install that has never opened it', async () => {
    // No fixture, no setup: this is the first request this database has ever seen for the form.
    const { status, body } = await getForm();
    expect(status).toBe(200);
    expect(body.data?.fields.length).toBeGreaterThan(0);
  });

  it('creates the form once, not once per visit', async () => {
    const first = await getForm();
    const second = await getForm();
    expect(second.status).toBe(200);
    expect(second.body.data?.id).toBe(first.body.data?.id);
  });

  it('lists every active source so each can be published, with or without a link yet', async () => {
    const { body } = await getForm();
    expect((body.data?.links ?? []).length).toBeGreaterThan(0);
    expect(body.data?.links.every((l) => l.token === null)).toBe(true);
  });

  it('records the internal source, which is what the applicant form asks for', async () => {
    const before = await getForm();
    const internal = await sourceId('internalHr');
    const res = await request(app)
      .patch('/api/v1/hr/recruitment-form')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ internalSourceId: internal, version: before.body.data?.version });
    expect(res.status).toBe(200);
    expect((res.body as { data: RecruitmentFormDto }).data.internalSourceId).toBe(internal);
  });

  it('classifies a source by what it IS, and leaves that classification alone', async () => {
    // `kind` describes the platform, not whether it has a link. Pinned here because the pressure to
    // edit it comes from the wrong direction: a screen that wants to show something for one kind
    // and not another. Nothing in this service reads it, so a reclassification would silently
    // rewrite domain data to satisfy a UI condition.
    const res = await request(app)
      .get('/api/v1/hr/applicant-sources')
      .query({ pageSize: 50, sortBy: 'key', sortDir: 'asc' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const byKey = Object.fromEntries(
      (res.body as { data: { key: string; kind: string }[] }).data.map((s) => [s.key, s.kind]),
    );
    expect(byKey).toMatchObject({
      companyWebsite: 'publicForm',
      mobileApp: 'publicForm',
      linkedin: 'integration',
      wuzzuf: 'integration',
      forasna: 'integration',
      facebook: 'manual',
      internalHr: 'manual',
      referral: 'manual',
      walkIn: 'manual',
      agency: 'manual',
    });
  });

  // Kept last in this block: publishing links changes what the listing test above asserts.
  it('publishes a link for any active platform, whatever its kind says', async () => {
    // Three of these are `integration`, one is `manual`, two are `publicForm` — and all six get a
    // link, which is the whole point. Publishing asks one question: is the source active. An admin
    // never has to retype a platform to make its link appear.
    const kinds = new Set<string>();
    for (const key of ['companyWebsite', 'mobileApp', 'wuzzuf', 'linkedin', 'forasna', 'facebook']) {
      const source = await getSource(key);
      kinds.add(source.kind);
      const published = await request(app)
        .post('/api/v1/hr/recruitment-form/links')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ sourceId: source.id });
      expect(published.status, `${key} (${source.kind}) could not be published to`).toBe(200);
      const link = (published.body as { data: RecruitmentFormDto }).data.links.find(
        (l) => l.sourceId === source.id,
      );
      // One form, one token per platform: the URL differs, what it opens does not.
      expect(link?.url, `${key} has no application URL`).toMatch(/\/apply\/[0-9a-f]{32}$/);
    }
    // If a future seed made them all one kind, the loop above would stop proving anything.
    expect([...kinds].sort()).toEqual(['integration', 'manual', 'publicForm']);
  });
});

// A platform's icon, end to end, through endpoints that already existed.
//
// The point of this suite is the absence of a feature endpoint: the image goes up through
// `POST /platform/files` like every other file — which is what applies the category's mime and
// size rules, versions the object and puts it behind the audited download path — and the source
// then just holds the id. If someone later adds `POST /hr/applicant-sources/:id/icon`, this suite
// keeps passing while the reason for it disappears, so the comment is the guard here, not a test.
describe('a platform carries an icon', () => {
  const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>');
  let wuzzufId = '';
  let fileId = '';

  it('has a seeded category for icons, with the image rules on it', async () => {
    const res = await request(app)
      .get('/api/v1/platform/file-categories')
      .query({ pageSize: 100 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const category = (res.body as { data: { key: string; allowedMimeTypes: string[] }[] }).data.find(
      (c) => c.key === 'hr-applicant-source-icons',
    );
    expect(category, 'the icon category was not seeded').toBeDefined();
    expect(category?.allowedMimeTypes).toEqual(['image/png', 'image/svg+xml']);
  });

  it('uploads the image through the platform files endpoint', async () => {
    const categories = await request(app)
      .get('/api/v1/platform/file-categories')
      .query({ pageSize: 100 })
      .set('Authorization', `Bearer ${adminToken}`);
    const categoryId = (categories.body as { data: { id: string; key: string }[] }).data.find(
      (c) => c.key === 'hr-applicant-source-icons',
    )?.id;
    wuzzufId = await sourceId('wuzzuf');

    const uploaded = await request(app)
      .post('/api/v1/platform/files')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('moduleId', 'hr')
      .field('entityType', 'applicantSource')
      .field('entityId', wuzzufId)
      .field('categoryId', categoryId ?? '')
      .attach('file', SVG, { filename: 'wuzzuf.svg', contentType: 'image/svg+xml' });
    expect(uploaded.status).toBe(201);
    fileId = (uploaded.body as { data: { id: string } }).data.id;
    expect(fileId).not.toBe('');
  });

  it('points the source at it — the catalog stores a reference, never the bytes', async () => {
    const before = await request(app)
      .get('/api/v1/hr/applicant-sources')
      .query({ pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    const version = (before.body as { data: { id: string; version: number }[] }).data.find(
      (s) => s.id === wuzzufId,
    )?.version;

    const res = await request(app)
      .patch(`/api/v1/hr/applicant-sources/${wuzzufId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ iconFileId: fileId, version });
    expect(res.status).toBe(200);
    expect((res.body as { data: { iconFileId: string | null } }).data.iconFileId).toBe(fileId);
  });

  it('and clearing it is sending null, not deleting the source', async () => {
    const before = await request(app)
      .get('/api/v1/hr/applicant-sources')
      .query({ pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    const row = (before.body as { data: { id: string; version: number }[] }).data.find(
      (s) => s.id === wuzzufId,
    );
    const res = await request(app)
      .patch(`/api/v1/hr/applicant-sources/${wuzzufId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ iconFileId: null, version: row?.version });
    expect(res.status).toBe(200);
    const data = (res.body as { data: { iconFileId: string | null; active: boolean } }).data;
    expect(data.iconFileId).toBeNull();
    expect(data.active).toBe(true);
  });

  it('answers null for a source that never had one', async () => {
    const res = await request(app)
      .get('/api/v1/hr/applicant-sources')
      .query({ pageSize: 50 })
      .set('Authorization', `Bearer ${adminToken}`);
    const walkIn = (res.body as { data: { key: string; iconFileId: string | null }[] }).data.find(
      (s) => s.key === 'walkIn',
    );
    expect(walkIn?.iconFileId).toBeNull();
  });
});

// Publishing had tests from the first commit. Withdrawing had none, and it answered 500 every
// time: its route was the one route in the app that read `validated(req)` without the `validate()`
// middleware that puts `validated` on the request, so the handler destructured `undefined`. The
// screen showed "Unexpected error". These four steps are the round trip an admin actually makes.
describe('an admin withdraws a published link', () => {
  let published = '';
  let token = '';

  it('publishes one to withdraw', async () => {
    published = await sourceId('agency');
    const res = await request(app)
      .post('/api/v1/hr/recruitment-form/links')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sourceId: published });
    expect(res.status).toBe(200);
    const link = (res.body as { data: RecruitmentFormDto }).data.links.find(
      (l) => l.sourceId === published,
    );
    token = link?.token ?? '';
    expect(link?.active).toBe(true);
    expect(token).not.toBe('');
  });

  it('withdraws it — HTTP 200, not the 500 the page reported', async () => {
    const revoked = await request(app)
      .delete(`/api/v1/hr/recruitment-form/links/${published}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(revoked.status).toBe(200);
    const link = (revoked.body as { data: RecruitmentFormDto }).data.links.find(
      (l) => l.sourceId === published,
    );
    // The row stays — the platform is still a platform — but it carries no usable URL.
    expect(link?.active).toBe(false);
    expect(link?.url).toBeNull();
  });

  it('and the withdrawn URL stops working for candidates', async () => {
    const gone = await request(app).get(`/api/v1/hr/public/apply/${token}`);
    expect(gone.status).toBe(404);
  });

  it('rejects a sourceId that is not an id, instead of failing somewhere deeper', async () => {
    const bad = await request(app)
      .delete('/api/v1/hr/recruitment-form/links/not-an-object-id')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(bad.status).toBe(400);
  });
});

// Every step a candidate's application goes through, each one its own assertion, so a green run
// names what was proven rather than hiding it behind one tick. This suite runs on REAL MongoDB —
// a downloaded server in CI, or MONGO_TEST_URI — which matters for the last step: the submission
// counter uses the positional `$` operator, and the stand-in database used for local browser work
// does not implement it.
describe('a candidate applies through a published link, signed in to nothing', () => {
  let token = '';
  let submitStatus = 0;
  let envelope: { success?: boolean; error?: unknown; data?: RecruitmentFormSubmissionDto } = {};
  let code = '';
  let publishedSource = '';

  it('publishes a link with a fresh, uncounted token', async () => {
    publishedSource = await sourceId('walkIn');
    const published = await request(app)
      .post('/api/v1/hr/recruitment-form/links')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sourceId: publishedSource });
    expect(published.status).toBe(200);
    const link = (published.body as { data: RecruitmentFormDto }).data.links.find(
      (l) => l.sourceId === publishedSource,
    );
    expect(link?.token).not.toBeNull();
    expect(link?.submissions).toBe(0);
    token = link?.token ?? '';
  });

  it('opens the public application page — HTTP 200, four questions', async () => {
    const publicForm = await request(app).get(`/api/v1/hr/public/apply/${token}`);
    expect(publicForm.status).toBe(200);
    expect((publicForm.body as { data: { fields: unknown[] } }).data.fields.length).toBe(4);
  });

  /** Upload one photo through the link, the way the page does, and return the id it answers with. */
  const uploadThroughLink = async (filename: string): Promise<string> => {
    const res = await request(app)
      .post(`/api/v1/hr/public/apply/${token}/national-id-card`)
      .attach('file', ONE_PIXEL_PNG, { filename, contentType: 'image/png' });
    expect(res.status).toBe(201);
    return (res.body as { data: { fileId: string } }).data.fileId;
  };

  it('accepts the submission — HTTP 200', async () => {
    // WHAT A REAL CANDIDATE HANDS OVER NOW, and all of it goes up through the link FIRST so the
    // submission only names ids: the service insists every photo came through this source's own
    // live link rather than from anywhere else.
    //
    //  · both sides of the card — the application is refused outright without them;
    //  · a military certificate, because this candidate's National ID says male.
    const frontFileId = await uploadThroughLink('card-front.png');
    const backFileId = await uploadThroughLink('card-back.png');
    const militaryServiceFileId = await uploadThroughLink('military.png');

    // AND THE CARD IS READ, not trusted. The submission is accepted only when the reader gets the
    // number off the photo AND it matches what the candidate typed, so a one-pixel PNG needs the
    // reader stubbed to the number below — there is no sidecar in a test run, and without a stub
    // every public application is refused with `ID_OCR_UNAVAILABLE`. The stub returns the typed
    // number: this test is about the submission being accepted, and the mismatch and unreadable
    // refusals are each covered on their own elsewhere.
    setNationalIdOcrProvider({
      id: 'integration-stub',
      available: true,
      extract: () => Promise.resolve({ nationalId: { value: '28805152101234', confidence: 'high' } }),
    });

    const submit = await request(app)
      .post(`/api/v1/hr/public/apply/${token}`)
      .send({
        nationalIdCard: { frontFileId, backFileId },
        // Every question the default form asks, all four required — a partial answer is a 400
        // about the missing ones, which is the form working, not the bug this suite guards.
        answers: {
          fullNameAr: 'أحمد محمد علي',
          nationalId: '28805152101234',
          primaryPhone: '01012345678',
          educationLevel: 'bachelor',
        },
        // «عرفتنا منين» is answered too, because the page always answers it: the dropdown opens
        // pre-selected on the source the link belongs to, so a real submission through this link
        // carries exactly this. Omitting it is a 400 naming `heardFrom`, which is the same
        // "partial answer" case as above rather than anything this suite is guarding.
        heardFrom: { sourceId: publishedSource },
        documents: { militaryService: militaryServiceFileId },
      });
    submitStatus = submit.status;
    envelope = submit.body as typeof envelope;
    // Put the real reader back immediately: it is process-wide, and a stub left in place would
    // quietly accept any card photo in every test that runs after this one.
    resetNationalIdOcrProvider();
    expect(submitStatus).toBe(200);
  });

  it('answers with a success envelope, not the error the page showed as "Unexpected error"', () => {
    expect(envelope.error).toBeUndefined();
    expect(envelope.success).toBe(true);
    code = envelope.data?.code ?? '';
    expect(code).toMatch(/^APP-\d{4}-\d+$/);
  });

  it('creates the applicant, findable by the code the candidate was given', async () => {
    const found = await request(app)
      .get('/api/v1/hr/applicants')
      .query({ search: code, pageSize: 10 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(found.status).toBe(200);
    const rows = (found.body as { data: { code: string; fullNameAr: string; intakeChannel: string }[] }).data;
    expect(rows.map((r) => r.code)).toEqual([code]);
    expect(rows[0]?.fullNameAr).toBe('أحمد محمد علي');
    expect(rows[0]?.intakeChannel).toBe('web');
  });

  it('increments the link submission counter from 0 to 1', async () => {
    const after = await getForm();
    const counted = after.body.data?.links.find((l) => l.sourceId === publishedSource);
    expect(counted?.submissions).toBe(1);
  });

  // ——— AND THE PEOPLE WHOSE JOB IT IS CAN SEE THEM ———
  //
  // The reported bug, and the hole in this suite: the application WAS saved and the page WAS
  // telling the truth, but the only reader ever asked was `adminToken`, who is organization-scoped
  // and therefore the one reader the bug could not touch. A candidate from the public page is
  // filed in NO branch — the form has nothing to pick, and `branchId` only mirrors a `placement`
  // HR writes later — so every branch-scoped recruiter's filter excluded them from the moment they
  // applied. 81 applicants, 81 screenings and 120 interviews had accumulated behind it.
  it('reaches the new-applicants list of a BRANCH-scoped recruiter, shown as coming from the website', async () => {
    const res = await request(app)
      .get('/api/v1/hr/applicants')
      .query({ pageSize: 100 })
      .set('Authorization', `Bearer ${recruiterToken}`);
    expect(res.status).toBe(200);
    const rows = (
      res.body as { data: { id: string; code: string; status: string; intakeChannel: string }[] }
    ).data;
    const applied = rows.find((r) => r.code === code);
    expect(applied, `the recruiter's list did not contain ${code}`).toBeDefined();
    expect(applied?.status).toBe('new');
    expect(applied?.intakeChannel).toBe('web');
  });

  it('is counted in the sidebar badge that same recruiter reads', async () => {
    // The badge and the list share `scopeFilter`, and they must agree: a count that sends HR to a
    // page which then shows nothing is the same bug wearing a number.
    const res = await request(app)
      .get('/api/v1/hr/recruitment/stage-counts')
      .set('Authorization', `Bearer ${recruiterToken}`);
    expect(res.status).toBe(200);
    const applicants = (
      res.body as { data: { stages: { key: string; count: number; buckets: Record<string, number> }[] } }
    ).data.stages.find((s) => s.key === 'applicants');
    // One «جديد» at least — the application that was just submitted, counted for this recruiter.
    expect(applicants?.buckets.new ?? 0).toBeGreaterThanOrEqual(1);
    expect(applicants?.count).toBeGreaterThanOrEqual(1);
  });

  it('opens by id, so the name in the row is a link that leads somewhere', async () => {
    // The id is resolved through the ADMIN, who can always see the row, so this test asks its own
    // question even when the list above is empty — otherwise a blank id would read as a pass.
    const byCode = await request(app)
      .get('/api/v1/hr/applicants')
      .query({ search: code, pageSize: 10 })
      .set('Authorization', `Bearer ${adminToken}`);
    const applicantId = (byCode.body as { data: { id: string }[] }).data[0]?.id ?? '';
    expect(applicantId).not.toBe('');

    const res = await request(app)
      .get(`/api/v1/hr/applicants/${applicantId}`)
      .set('Authorization', `Bearer ${recruiterToken}`);
    expect(res.status).toBe(200);

    // And the file is not a shell. The candidate's history mirrors THEIR branch, so it is filed
    // nowhere for the same reason they are: widening the applicant alone would open a page whose
    // history is blank — a worse answer than the 404, because it looks like nothing happened.
    const timeline = await request(app)
      .get(`/api/v1/hr/applicants/${applicantId}/timeline`)
      .set('Authorization', `Bearer ${recruiterToken}`);
    expect(timeline.status).toBe(200);
    expect((timeline.body as { data: unknown[] }).data.length).toBeGreaterThan(0);
  });

  it('does not come with another branch’s PLACED candidate attached', async () => {
    // The other half, and the half worth guarding: what became visible is the not-yet-placed, not
    // everything. A candidate already filed to another branch is still theirs alone.
    const res = await request(app)
      .get('/api/v1/hr/applicants')
      .query({ pageSize: 100 })
      .set('Authorization', `Bearer ${recruiterToken}`);
    const codes = (res.body as { data: { code: string }[] }).data.map((r) => r.code);
    expect(codes).toContain(code);
    expect(codes).not.toContain(otherBranchCode);
  });

  // ── «غير المُسنَدين فقط» — the queue the dashboard's checkbox asks for ──────

  it('has its own queue: `unassigned=1` returns it and leaves every placed candidate out', async () => {
    // The dashboard's «Unassigned only» checkbox. An administrator who sees everything is the
    // honest caller to ask, because for them the flag is the ONLY thing narrowing the list — so
    // what comes back is what the filter does, not what a scope already did.
    const res = await request(app)
      .get('/api/v1/hr/applicants')
      .query({ pageSize: 100, unassigned: true })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const rows = (res.body as { data: { code: string; branchId: string | null }[] }).data;
    expect(rows.map((r) => r.code)).toContain(code);
    expect(rows.map((r) => r.code)).not.toContain(otherBranchCode);
    // Every row in the queue really is unplaced — the point of the queue.
    for (const row of rows) expect(row.branchId, row.code).toBeNull();
  });

  it('narrows the recruiter’s list rather than widening it — the flag is not a way out of scope', async () => {
    // The flag must never become a back door: asking for «the unplaced» cannot hand a branch
    // recruiter another branch's candidate, because the scope clause still runs beside it.
    const res = await request(app)
      .get('/api/v1/hr/applicants')
      .query({ pageSize: 100, unassigned: true })
      .set('Authorization', `Bearer ${recruiterToken}`);
    expect(res.status).toBe(200);
    const rows = (res.body as { data: { code: string; branchId: string | null }[] }).data;
    expect(rows.map((r) => r.code)).toContain(code);
    expect(rows.map((r) => r.code)).not.toContain(otherBranchCode);
    for (const row of rows) expect(row.branchId, row.code).toBeNull();
  });

  it('is off unless asked for: the plain list still carries the placed candidates', async () => {
    // The pair to the two above — otherwise a filter that returned the unplaced in every case
    // would pass them both.
    const res = await request(app)
      .get('/api/v1/hr/applicants')
      .query({ pageSize: 100 })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    const rows = (res.body as { data: { code: string }[] }).data.map((r) => r.code);
    expect(rows).toContain(code);
    expect(rows).toContain(otherBranchCode);
  });
});

// «نموذج التقديم» decides which papers the page asks for, and the mother's name is a standard
// question saved on the applicant. A form saved before these settings existed asks for exactly what
// it did before (the suite above submits with no birth certificate and is still accepted).
describe('the papers HR switches on, and the mother\'s name', () => {
  let token = '';
  let source = '';

  const upload = async (filename: string): Promise<string> => {
    const res = await request(app)
      .post(`/api/v1/hr/public/apply/${token}/national-id-card`)
      .attach('file', ONE_PIXEL_PNG, { filename, contentType: 'image/png' });
    expect(res.status).toBe(201);
    return (res.body as { data: { fileId: string } }).data.fileId;
  };

  it('saves the papers and the mother\'s-name question on the form', async () => {
    const before = await getForm();
    const form = before.body.data as RecruitmentFormDto;
    expect(form.papers.birthCertificate).toBe('optional');
    const saved = await request(app)
      .patch('/api/v1/hr/recruitment-form')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fields: [...form.fields, { type: 'builtin', key: 'motherName', required: true }],
        papers: { ...form.papers, birthCertificate: 'required', drivingLicense: 'off' },
        version: form.version,
      });
    expect(saved.status).toBe(200);
    const after = (saved.body as { data: RecruitmentFormDto }).data;
    expect(after.papers.birthCertificate).toBe('required');
    expect(after.papers.drivingLicense).toBe('off');

    source = await sourceId('walkIn');
    const link = (await getForm()).body.data?.links.find((l) => l.sourceId === source);
    token = link?.token ?? '';
    expect(token).not.toBe('');
  });

  it('tells the public page which papers to show', async () => {
    const res = await request(app).get(`/api/v1/hr/public/apply/${token}`);
    const data = (res.body as { data: { papers: Record<string, string>; fields: { key: string }[] } }).data;
    expect(data.papers.birthCertificate).toBe('required');
    expect(data.papers.drivingLicense).toBe('off');
    expect(data.fields.map((f) => f.key)).toContain('motherName');
  });

  const answers = {
    fullNameAr: 'محمود حسن علي',
    nationalId: '29001011201234',
    primaryPhone: '01012345679',
    educationLevel: 'bachelor',
    motherName: 'سعاد محمد أحمد علي',
  };
  const stubReader = (): void =>
    setNationalIdOcrProvider({
      id: 'integration-stub',
      available: true,
      extract: () => Promise.resolve({ nationalId: { value: answers.nationalId, confidence: 'high' } }),
    });

  it('refuses an application without a paper set to «مطلوب»', async () => {
    const frontFileId = await upload('front.png');
    const backFileId = await upload('back.png');
    const militaryService = await upload('military.png');
    stubReader();
    const res = await request(app)
      .post(`/api/v1/hr/public/apply/${token}`)
      .send({
        nationalIdCard: { frontFileId, backFileId },
        answers,
        heardFrom: { sourceId: source },
        documents: { militaryService },
      });
    resetNationalIdOcrProvider();
    expect(res.status).toBe(400);
    const details = (res.body as { error: { details: { field: string }[] } }).error.details;
    expect(details.map((d) => d.field)).toContain('birthCertificate');
  });

  it('accepts it with the paper, and saves the mother\'s name on the applicant', async () => {
    const frontFileId = await upload('front.png');
    const backFileId = await upload('back.png');
    const militaryService = await upload('military.png');
    const birthCertificate = await upload('birth.png');
    stubReader();
    const res = await request(app)
      .post(`/api/v1/hr/public/apply/${token}`)
      .send({
        nationalIdCard: { frontFileId, backFileId },
        answers,
        heardFrom: { sourceId: source },
        documents: { militaryService, birthCertificate },
      });
    resetNationalIdOcrProvider();
    expect(res.status).toBe(200);
    const code = (res.body as { data: RecruitmentFormSubmissionDto }).data.code;
    const found = await request(app)
      .get('/api/v1/hr/applicants')
      .query({ search: code, pageSize: 10 })
      .set('Authorization', `Bearer ${adminToken}`);
    const row = (found.body as { data: { id: string }[] }).data[0];
    const applicant = await request(app)
      .get(`/api/v1/hr/applicants/${row?.id ?? ''}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect((applicant.body as { data: { motherName: string | null } }).data.motherName).toBe(answers.motherName);
  });

  // WHICH REFUSAL THE CANDIDATE GETS, and why the difference is the whole point.
  //
  // «لم نتمكن من قراءة البطاقة. صوّر كل وجه مرة أخرى…» is an instruction about a photograph, and
  // the apply page gave it to candidates whose photographs were sharp, flat and fully in frame —
  // for a day and a half — because the sidecar was down and the gate could not tell the two apart.
  // Every «no number came back» looked identical: a reader that answered «I read nothing» and a
  // reader that never answered at all. The second one is not the candidate's problem and no
  // retake can fix it; it is `ID_OCR_UNAVAILABLE`, «try again in a few minutes».
  //
  // The rest of the gate must not move an inch, so each refusal it already made is pinned here
  // beside the new one, and the identity check with them.
  describe('the card gate says what actually went wrong', () => {
    const papers = async (): Promise<Record<string, string>> => ({
      militaryService: await upload('military.png'),
      birthCertificate: await upload('birth.png'),
    });

    /** Submit with the reader stubbed to `extract`, and hand back the refusal's code. */
    const submitWith = async (
      extract: () => Promise<Record<string, unknown>>,
    ): Promise<{ status: number; code: string; calls: number }> => {
      let calls = 0;
      setNationalIdOcrProvider({
        id: 'integration-stub',
        available: true,
        extract: () => {
          calls += 1;
          return extract();
        },
      });
      const frontFileId = await upload('front.png');
      const backFileId = await upload('back.png');
      const res = await request(app)
        .post(`/api/v1/hr/public/apply/${token}`)
        .send({
          nationalIdCard: { frontFileId, backFileId },
          answers,
          heardFrom: { sourceId: source },
          documents: await papers(),
        });
      resetNationalIdOcrProvider();
      const details = (res.body as { error?: { details?: { code: string }[] } }).error?.details ?? [];
      return { status: res.status, code: details[0]?.code ?? '', calls };
    };

    it('a reader that never answered is unavailable, NOT an unreadable card', async () => {
      const { status, code } = await submitWith(() => Promise.resolve({ unavailable: true }));
      expect(status).toBe(400);
      expect(code).toBe('ID_OCR_UNAVAILABLE');
    });

    it('and is asked once, not twice — there is no point swapping the sides at a dead reader', async () => {
      // The gate re-reads with the sides exchanged when nothing usable came back, because
      // candidates do put them in the wrong boxes. Against a reader that is down that is a second
      // helping of the same timeout, paid by someone already waiting.
      const { calls } = await submitWith(() => Promise.resolve({ unavailable: true }));
      expect(calls).toBe(1);
    });

    it('a reader that answered and read no number is still an unreadable card', async () => {
      const { status, code, calls } = await submitWith(() => Promise.resolve({}));
      expect(status).toBe(400);
      expect(code).toBe('ID_CARD_UNREADABLE');
      // Still worth exchanging the sides for: the front may genuinely be in the back's box.
      expect(calls).toBe(2);
    });

    it('a rejected photograph is still an unreadable card', async () => {
      const { code } = await submitWith(() =>
        Promise.resolve({
          nationalId: { value: answers.nationalId, confidence: 'high' },
          quality: { front: { verdict: 'reject', reasons: ['blurred'] }, back: { verdict: 'accept', reasons: [] } },
        }),
      );
      expect(code).toBe('ID_CARD_UNREADABLE');
    });

    it('a number read with low confidence is still an unreadable card', async () => {
      const { code } = await submitWith(() =>
        Promise.resolve({ nationalId: { value: answers.nationalId, confidence: 'low' } }),
      );
      expect(code).toBe('ID_CARD_UNREADABLE');
    });

    it('a number that is not a valid Egyptian National ID is still an unreadable card', async () => {
      // Fourteen digits, and none of them a real card: the century digit is 0.
      const { code } = await submitWith(() =>
        Promise.resolve({ nationalId: { value: '09001011201234', confidence: 'high' } }),
      );
      expect(code).toBe('ID_CARD_UNREADABLE');
    });

    it('THE IDENTITY CHECK STILL BITES: a card that is not the typed number is a mismatch', async () => {
      // The one refusal that must never soften. A different valid card, read clearly.
      const { status, code } = await submitWith(() =>
        Promise.resolve({ nationalId: { value: '29001011500026', confidence: 'high' } }),
      );
      expect(status).toBe(400);
      expect(code).toBe('ID_CARD_MISMATCH');
    });
  });
});
