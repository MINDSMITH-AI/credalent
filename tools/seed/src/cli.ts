// pnpm db:seed [--reset] | --business. Connects as DATABASE_URL (the app role, under row-level security) from the environment or
// .env.local; refused unless APP_ENV is local, dev or test. SEED_ADMIN_EMAILS (optional) adds admins (AIV-P0-931);
// SEED_REVIEWER_EMAIL (optional) also seeds "Credalent Demo" for the directory reviewers (AIV-P1-241).
import { createDb } from '@credalent/db/client';
import { seedBusiness, SeedPlanUnusable } from './business/seed.ts';
import { parseAdminEmails, SeedRefused, seedDemo } from './seed.ts';

const url = process.env['DATABASE_URL'];
if (!url) {
  console.error('Set DATABASE_URL (see docs/runbooks/local-development.md).');
  process.exit(1);
}
const db = createDb(url, { max: 1 });
async function demo() {
  const adminEmails = process.env['SEED_ADMIN_EMAILS'];
  const reviewerEmail = process.env['SEED_REVIEWER_EMAIL'];
  const id = await seedDemo(db, {
    appEnv: process.env['APP_ENV'],
    reset: process.argv.includes('--reset'),
    adminEmails,
    reviewerEmail,
  });
  // The count only, never the addresses (AGENTS.md 1.2).
  console.log(
    `Seeded the synthetic demo workspace ${id}; ${parseAdminEmails(adminEmails).length} admins added from SEED_ADMIN_EMAILS.`,
  );
  console.log(
    reviewerEmail?.trim()
      ? 'Seeded "Credalent Demo" with its reviewer account from SEED_REVIEWER_EMAIL.'
      : '"Credalent Demo" not seeded: SEED_REVIEWER_EMAIL is unset.',
  );
}

async function business() {
  if (process.argv.includes('--reset'))
    throw new Error('--reset is for the demo workspace; business examples are never removed (--business alone).');
  const written = await seedBusiness(db, { appEnv: process.env['APP_ENV'] });
  console.log(
    `Business examples up to ${written.lastDay}: ${written.companies} companies, ${written.plusMembers} Plus members, ${written.requests} support requests.`,
  );
}

try {
  await (process.argv.includes('--business') ? business() : demo());
} catch (error) {
  // The message and name only: a database error's detail can echo row values (AGENTS.md 1.2).
  console.error(
    error instanceof SeedRefused || error instanceof SeedPlanUnusable
      ? error.message
      : error instanceof Error
        ? `Seed failed: ${error.name}: ${error.message}`
        : 'Seed failed',
  );
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
