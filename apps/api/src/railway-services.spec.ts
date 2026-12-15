// The Railway services' settings, held to the code they run.
//
// Railway stops reading Config as Code (railway.json, railway.toml) on 2027-01-01. On 2026-12-15
// the owner chose to set the same values in each service's settings on Railway and delete the
// files, rather than adopt Infrastructure as Code while its SDK is in beta. What is set there is
// recorded in infra/railway/services.json, which Railway does not read: a change in the dashboard
// changes the record in the same pull request, and the other way round
// (docs/09-guides/railway-deployment.md §0).
//
// The specs that read railway.json now read the record. Nothing here can see the dashboard: these
// checks make the record agree with the code, and the pull request makes the dashboard agree with
// the record. The index sync's pre-deploy command is checked beside the CLI it runs, in
// operator-cli-build.spec.ts.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

interface ServiceSettings {
  $comment: string;
  source: { rootDirectory: string | null; configFilePath: string | null };
  build: {
    builder: 'RAILPACK' | 'DOCKERFILE';
    buildEnvironment: string;
    dockerfilePath: string | null;
    buildCommand: string | null;
    watchPatterns: string[] | null;
  };
  deploy: {
    preDeployCommand: string[] | null;
    preDeployTimeout: number | null;
    startCommand: string | null;
    healthcheckPath: string | null;
    healthcheckTimeout: number | null;
    restartPolicyType: string;
    restartPolicyMaxRetries: number;
    numReplicas: number;
  };
}

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../../..');
const RECORD_FILE = 'infra/railway/services.json';
const GUIDE = 'docs/09-guides/railway-deployment.md';
const RECORD = JSON.parse(readFileSync(join(ROOT, RECORD_FILE), 'utf8')) as {
  $comment: string[];
  services: Record<string, ServiceSettings>;
};
const PKG = JSON.parse(readFileSync(join(HERE, '../package.json'), 'utf8')) as {
  scripts: Record<string, string>;
};

/** A service the record must hold — the test fails by name rather than on `undefined`. */
const service = (name: string): ServiceSettings => {
  const found = RECORD.services[name];
  if (found === undefined) throw new Error(`${RECORD_FILE} has no "${name}" service`);
  return found;
};

const API = service('Egycash ECMS');
const WORKER = service('Worker');
const OCR = service('OCR');

describe(`${RECORD_FILE} — the record of what is set on Railway`, () => {
  it('names the services Railway builds from this repository, by their names on Railway', () => {
    // A service added on Railway (ClamAV, the day it is switched on) is added here in the same
    // pull request, with its settings — the guide lists ClamAV's. An image or database service
    // (Redis; n8n's, when the automation module deploys it) is not: nothing of it is built here.
    expect(Object.keys(RECORD.services)).toEqual(['Egycash ECMS', 'Worker', 'OCR']);
  });

  it('records the same settings for every service, an empty one as null', () => {
    // So a setting left empty in the dashboard is told apart from one nobody recorded.
    const shape = (s: ServiceSettings): string[] =>
      Object.entries(s)
        .filter(([key]) => key !== '$comment')
        .flatMap(([group, fields]) =>
          Object.keys(fields as object).map((field) => `${group}.${field}`),
        )
        .sort();
    for (const [name, settings] of Object.entries(RECORD.services)) {
      expect(shape(settings), name).toEqual(shape(API));
      expect(settings.$comment, `${name} says what it runs`).not.toBe('');
    }
  });

  it('says what it is, and where the guide is', () => {
    const comment = RECORD.$comment.join(' ');
    expect(comment).toContain('Railway does not read it');
    expect(comment).toContain('same pull request');
    expect(comment).toContain(GUIDE);
    // And what it leaves out: the services Railway builds nothing of from this repository (Redis,
    // n8n's image) and the settings the code does not depend on.
    expect(comment).toContain('Image and database services');
    expect(comment).toContain('are not recorded');
  });

  it('points no service at a config file — Railway reads its settings from the service', () => {
    for (const [name, settings] of Object.entries(RECORD.services)) {
      expect(settings.source.configFilePath, `${name}: clear its Railway Config File`).toBeNull();
    }
  });
});

describe('the api and the worker', () => {
  it('start through npm, so npm states its version to /system/stack', () => {
    // `npm run` sets npm_config_user_agent, and the software page reads the npm version out of it
    // (env.ts); `node dist/server.js` as the start command would leave it «not reported».
    expect(API.deploy.startCommand).toBe('npm run start -w apps/api');
    expect(WORKER.deploy.startCommand).toBe('npm run start:worker -w apps/api');
    // And the scripts they name start the built entrypoints, which exist on the image.
    expect(PKG.scripts['start']).toBe('node dist/server.js');
    expect(PKG.scripts['start:worker']).toBe('node dist/worker.js');
  });

  it('both build the api, which regenerates the /system/stack manifest at deploy', () => {
    // docs/12-planning/system-stack-page.md §13: the api's build runs gen-software-stack.mjs, so a
    // deploy always bundles what is installed. Both services ship that bundle.
    expect(PKG.scripts['build']).toMatch(/^node \.\.\/\.\.\/scripts\/gen-software-stack\.mjs && /);
    for (const [name, settings] of [
      ['Egycash ECMS', API],
      ['Worker', WORKER],
    ] as const) {
      const command = settings.build.buildCommand ?? '';
      expect(command, name).toContain('npm run build -w apps/api');
      // The api compiles against the contracts' built output, so they are built first.
      expect(command.indexOf('npm run build -w packages/contracts'), name).toBe(0);
    }
    // The api serves the web app from the same origin (WEB_STATIC_DIR), so its service builds it.
    expect(API.build.buildCommand).toContain('npm run build -w apps/web');
  });

  it("checks the api's health on the readiness route the api serves", () => {
    const app = readFileSync(join(HERE, 'app.ts'), 'utf8');
    expect(API.deploy.healthcheckPath).toBe('/health/ready');
    expect(app).toContain(`app.get('${API.deploy.healthcheckPath}', healthReady);`);
    // The window server.ts and the Fleet go-live steps are written against: nothing slow is
    // awaited before the port opens.
    expect(API.deploy.healthcheckTimeout).toBe(300);
  });

  it('run one replica each', () => {
    // area.service.ts checks and writes an area's name one at a time inside the process
    // (`oneAtATime`), so a second api replica would let two spellings of one new name both pass.
    // Move that lock out of the process before raising this.
    const areas = readFileSync(join(HERE, 'modules/operations/areas/area.service.ts'), 'utf8');
    expect(areas).toContain('const oneAtATime = ');
    expect(API.deploy.numReplicas).toBe(1);
    // One worker is the reviewed configuration (the guide's §8).
    expect(WORKER.deploy.numReplicas).toBe(1);
  });
});

describe('the OCR sidecar', () => {
  it('builds from the Dockerfile in its root directory', () => {
    expect(OCR.build.builder).toBe('DOCKERFILE');
    expect(OCR.source.rootDirectory).toBe('/spikes/national-id-ocr');
    const dockerfile = join(ROOT, OCR.source.rootDirectory ?? '', OCR.build.dockerfilePath ?? '');
    expect(existsSync(dockerfile), relative(ROOT, dockerfile)).toBe(true);
    // Its COPY lines are relative to that folder: without the root directory the build fails.
    for (const pattern of OCR.build.watchPatterns ?? []) {
      expect(pattern.startsWith(`${OCR.source.rootDirectory}/`), pattern).toBe(true);
    }
  });

  it('has no start command — the image starts itself', () => {
    // The image declares ENTRYPOINT ["python"]; a Railway start command is layered onto it, and
    // an `npm …` one fails on an image with no Node.
    expect(OCR.deploy.startCommand).toBeNull();
    const dockerfile = readFileSync(join(ROOT, 'spikes/national-id-ocr/Dockerfile'), 'utf8');
    expect(dockerfile).toMatch(/^ENTRYPOINT \["python"\]$/m);
  });
});

describe('no Config as Code file is left for Railway to read', () => {
  it('has no railway.json or railway.toml anywhere in the repository', () => {
    // Until 2027-01-01 Railway reads one at the repository's root or a service's root, and what
    // it says wins over the service's settings — silently. After that it reads none, and a file
    // that looks like configuration would mislead whoever reads it.
    //
    // What git holds or would add — every tracked file and every new one it does not ignore, as
    // the working tree has it — not every file on disk: Railway builds commits, and a worktree of
    // an older branch under .claude/ is not one (git lists a nested checkout as a folder, not its
    // files).
    const RAILWAY_FILE = /(?:^|\/)railway(?:\.[^/]+)?\.(?:json|toml)$/i;
    const found = execFileSync(
      'git',
      ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
      {
        cwd: ROOT,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      },
    )
      .split('\0')
      .filter((path) => RAILWAY_FILE.test(path) && existsSync(join(ROOT, path)));
    const HOW = `set it in the service's settings on Railway and record it in ${RECORD_FILE}`;
    expect(found, `${HOW} (${GUIDE} §0)`).toEqual([]);
  });
});
