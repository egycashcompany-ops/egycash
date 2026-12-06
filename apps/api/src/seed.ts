// Runnable seed entrypoint — every environment's first two accounts, run once from the service
// shell in production (deployment guide §4). The seed DATA lives in seed-data.ts (importable, no
// side effects); this file boots the platform, applies it, and exits. In production it refuses
// the published dev passwords before it writes anything (`assertSeedPasswordsUsable`), and the
// logins it creates keep two-step sign-in enforced.
import { assertSeedPasswordsUsable, env, isProduction } from './infrastructure/config/env';
import { logger } from './infrastructure/logging/logger';
import { disconnectMongo } from './infrastructure/database/mongo';
import { closeCache } from './infrastructure/redis/cache';
import { closeQueues } from './infrastructure/queue/jobs';
import { bootPlatform } from './platform/kernel/bootstrap';
import { moduleManifests } from './modules';
import { seedDevData } from './seed-data';

const main = async (): Promise<void> => {
  // Refused before the platform even boots: nothing is written for a seed that cannot finish.
  assertSeedPasswordsUsable({
    nodeEnv: env.NODE_ENV,
    adminPassword: env.SEED_ADMIN_PASSWORD,
    hrPassword: env.SEED_HR_PASSWORD,
  });
  await bootPlatform({ modules: moduleManifests });
  await seedDevData();
  logger.info(
    { admin: env.SEED_ADMIN_EMAIL, hr: env.SEED_HR_EMAIL },
    isProduction
      ? 'seed complete — sign in and enrol two-step sign-in'
      : 'seed complete — dev logins ready',
  );
  await Promise.allSettled([disconnectMongo(), closeCache(), closeQueues()]);
  process.exit(0);
};

main().catch((error: unknown) => {
  logger.fatal({ err: error }, 'seed failed');
  process.exit(1);
});
