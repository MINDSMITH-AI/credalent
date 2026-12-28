import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { expect, test, type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { newAddress, signIn } from './auth.ts';
import { choose } from './choose.ts';
import { expectAccessible, hydrated } from './gallery.ts';
import { approvedWorkspace, syntheticUser } from './workspaces.ts';

// AIV-P2-216, J1 step: an admin makes a group and its leader invites someone into it. Needs the browser, the server and
// the database together: two people, one after the other, on what the other stored. The leader's limits are
// tests/integration groups.test.ts and groups-page.test.ts, the forms and previews Groups.test.tsx. Synthetic people only.

/** Runs `work` on a connection of its own, as the app's database role. */
const withDb = async <T>(work: (db: ReturnType<typeof createDb>) => Promise<T>) => {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await work(db);
  } finally {
    await db.$client.end();
  }
};

/** Settings, "People and jobs", "Groups": the way both of them get there. */
const openGroups = async (page: Page) => {
  await page.goto('/app/settings#members');
  await page.getByRole('link', { name: 'Groups', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Groups' })).toBeVisible();
};

test('an admin makes a group, and its leader invites a recruiter into it', async ({ page, browser, baseURL }) => {
  const [omar, yara, hana] = [newAddress('omar'), newAddress('yara'), newAddress('hana')];
  const { workspaceId, creatorUserId } = await approvedWorkspace(omar, `Groups ${Date.now()}`);
  await withDb(async (db) => {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const leader = await syntheticUser(db, yara);
    await workspaces.withWorkspace({ userId: creatorUserId, secondFactor: true }, workspaceId, async (ctx) => {
      await workspaces.addSyntheticMember(ctx, leader, 'recruiter');
      const title = 'Bank platform engineer';
      await createJobs(workspaces, audit).createJob(ctx, {
        title,
        jobType: 'ai_llm_engineering',
        description: `${title}, a synthetic e2e job for groups.`,
        synthetic: true,
      });
    });
  });

  await signIn(page, { email: omar });
  await openGroups(page);
  const make = page.getByRole('button', { name: 'New group' });
  await hydrated(make);
  await make.click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Banking');
  await choose(page.getByLabel('Who leads it?'), { label: yara.slice(0, yara.indexOf('@')) });
  await page.getByRole('checkbox', { name: 'Bank platform engineer' }).check();
  await page.getByRole('button', { name: 'Make the group' }).click();
  const preview = page.getByRole('dialog', { name: 'Make the group Banking?' });
  await expect(preview.getByText('will then see only this group’s work')).toBeVisible();
  await preview.getByRole('button', { name: 'Make the group' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Banking' })).toBeVisible();
  await expect(page.getByText('1 open job.')).toBeVisible();
  await expectAccessible(page);

  const leader = await browser.newPage({ baseURL: baseURL ?? '' });
  await signIn(leader, { email: yara });
  await openGroups(leader);
  await expect(leader.getByRole('button', { name: 'New group' })).toHaveCount(0);
  const add = leader.getByRole('button', { name: 'Add someone to Banking' });
  await hydrated(add);
  await add.click();
  await leader.getByRole('link', { name: 'Invite someone new' }).click();
  const email = leader.getByRole('textbox', { name: 'Work email' });
  await hydrated(email);
  await email.fill(hana);
  await leader.getByRole('button', { name: 'Send invitation' }).click();
  const send = leader.getByRole('dialog', { name: 'Preview: add 1 person as Recruiter' });
  await expect(send.getByText('They join Banking and will see only this group’s work.')).toBeVisible();
  await send.getByRole('button', { name: 'Send invitation' }).click();
  await expect(leader.getByText('1 invitation sent.')).toBeVisible();
  await leader.close();

  // What was stored: her invitation into the group from its leader, its audit entry and her email.
  const stored = await withDb((db) =>
    withWorkspace(db, workspaceId, async (tx) => {
      const [invitation] = await tx.execute<{ group: string; actor: string; channel: string }>(
        sql`select g.name as group, e.actor_id as actor, i.channel from workspaces.invitation i
          join workspaces.work_group g on g.id = i.group_id
          join audit.entry e on e.subject_id::text = i.id::text and e.action = 'member.invited'
          where i.email = ${hana} and i.role = 'recruiter'`,
      );
      return invitation;
    }),
  );
  expect(stored).toMatchObject({ group: 'Banking', channel: 'email' });
  expect(stored?.actor).toBe(await withDb((db) => syntheticUser(db, yara)));
});
