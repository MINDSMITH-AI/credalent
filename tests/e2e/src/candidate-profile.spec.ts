import { randomUUID } from 'node:crypto';
import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import { createEvidence } from '@credalent/evidence/composition';
import type { WorkspaceContext } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P1-210, a step of J2: a listed GitHub profile the app could not read, answered by the candidate with a repository
// link and a GitHub sign-in, on AP's workspace "Demo" (seed.ts). What the profile shows is CandidateProfile.test.tsx,
// AgainstNeed.test.tsx and Glance.test.tsx; who may read it is tests/integration/src/candidate-profile.test.ts and
// loadProfile.test.ts.
const AP = 'ap@example.com';

/** Runs `work` as AP in Demo, on its own connection. */
async function asAp<T>(
  work: (ctx: WorkspaceContext, evidence: ReturnType<typeof createEvidence>) => Promise<T>,
): Promise<T> {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const [user] = await db.execute<{ id: string }>(sql`select id from identity."user" where email = ${AP}`);
    const userId = user?.id ?? '';
    const workspaceId = (await workspaces.activeWorkspace(userId)) ?? '';
    return await workspaces.withWorkspace({ userId }, workspaceId, (ctx) =>
      work(ctx, createEvidence(workspaces, audit)),
    );
  } finally {
    await db.$client.end();
  }
}

/**
 * Maria Santos's request for Senior AI Engineer: any open one closed, then a new one sent by link (AIV-P1-204's send,
 * called on the module; she has no email on file) and its id and link token returned.
 */
const mariaRequest = () =>
  asAp(async (ctx, evidence) => {
    const [ids] = await ctx.tx.execute<{ candidateId: string; jobId: string }>(sql`
      select (select id from candidates.person where display_name = 'Maria Santos') as "candidateId",
             (select id from jobs.job where title = 'Senior AI Engineer') as "jobId"`);
    const { candidateId = '', jobId = '' } = ids ?? {};
    const open = await evidence.getOpenRequest(ctx, candidateId, jobId);
    if (open) await evidence.closeRequest(ctx, open.id);
    const draft = await evidence.createDraftRequest(ctx, { candidateId, jobId });
    const [sent] = await evidence.sendRequests(ctx, [
      {
        requestId: draft.id,
        message: 'Hi Maria, a repository link please.',
        reason: 'Synthetic: missing evidence',
        followUp: false,
        channel: 'link',
      },
    ]);
    return { requestId: draft.id, token: sent?.portalToken ?? '' };
  });

/** What Maria's listed-profile item holds, and its request's status, as stored. */
const profileAnswer = (requestId: string) =>
  asAp(async (ctx) => {
    const [row] = await ctx.tx.execute<{ link: string | null; status: string }>(sql`
      select p.link, r.status from evidence.request_profile_item p join evidence.request r on r.id = p.request_id
      where p.request_id = ${requestId}`);
    return row;
  });

// AIV-P1-210 Scenario: The candidate gives a repository link in its own slot.
test(`Scenario: The candidate gives a repository link in the listed-profile slot`, async ({ page }) => {
  const { requestId, token } = await mariaRequest();
  await page.goto(`/r/${token}`);
  // The upload page's address is the opaque token only.
  expect(new URL(page.url()).pathname).toMatch(/^\/r\/[A-Za-z0-9_-]{43}$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Maria, show us the work behind two things you told us',
  );
  const slot = page.getByRole('region', { name: '1. A public repository of your own work' });
  await expect(slot).toContainText('What you told us:');
  await expect(slot).toContainText('GitHub profile github.com/maria-santos-credalent-example');
  await expect(slot).toContainText('Your CV lists a GitHub profile we could not open.');
  await expectAccessible(page);
  await slot
    .getByRole('textbox', { name: 'Link to the work' })
    .fill('https://github.com/maria-santos-credalent-example/rag-eval-harness');
  // A request that asks for proof cannot be sent without it. A different account than the CV's is recorded as what it
  // is, and leaves her CV's repositories asking still, so the other specs on this database read the same.
  await page.getByRole('button', { name: 'Sign in with GitHub' }).click();
  await page.getByRole('textbox', { name: 'Login' }).fill('other-credalent-example');
  await page.getByRole('button', { name: 'Authorize' }).click();
  await expect(page.getByText('GitHub account confirmed: other-credalent-example')).toBeVisible();
  await page.getByRole('button', { name: 'Send to the hiring team' }).click();
  await expect(
    page.getByText('Thank you, Maria. Your evidence has gone to the hiring team for Senior AI Engineer.'),
  ).toBeVisible();
  expect(await profileAnswer(requestId)).toEqual({
    link: 'https://github.com/maria-santos-credalent-example/rag-eval-harness',
    status: 'answered',
  });
});

/**
 * A stored code reading of Sara's repository on her job's heaviest competency, as the worker would leave it (AIV-P1-194),
 * with its evidence item and its link; with no mapping asked for, no score moves. Returns the ids to remove it by.
 */
const saraReading = () =>
  asAp(async (ctx) => {
    const [ids] = await ctx.tx.execute<{
      candidateId: string;
      jobId: string;
      sourceId: string;
      competencyId: string;
      competency: string;
    }>(sql`
      select p.id as "candidateId", j.id as "jobId", s.id as "sourceId", c.id as "competencyId", c.name as competency
      from candidates.person p
      join evidence.source s on s.candidate_id = p.id and s.kind = 'repository'
      join jobs.job j on j.title = 'Senior AI Engineer'
      join jobs.rubric_version v on v.job_id = j.id and v.status = 'approved'
      join jobs.competency c on c.rubric_version_id = v.id
      where p.display_name = 'Sara Al Qahtani'
      order by c.weight_percent desc, c.name limit 1`);
    if (!ids) throw new Error('The seed has no repository of Sara on this job.');
    const itemId = randomUUID();
    const finding = {
      anchorLevel: 3,
      observation: 'Waits for the total to show.',
      path: 'tests/checkout.spec.ts',
      startLine: 41,
      endLine: 44,
      excerpt: "await expect(total).toHaveText('AED 49.00');",
    };
    await ctx.tx.execute(sql`
      insert into evidence.item (id, workspace_id, source_id, candidate_id, excerpt, excerpt_span, provenance, strength,
        limit_statement, synthetic, created_at)
      values (${itemId}, ${ctx.workspaceId}, ${ids.sourceId}, ${ids.candidateId}, 'Level 3 of 5', 'AI reading of code',
        'submitted', 'medium', 'One file read.', true, now())`);
    // Without a link the item is a withdrawn reading's, which no read returns.
    await ctx.tx.execute(sql`
      insert into evidence.competency_link (workspace_id, item_id, job_id, competency_id, level)
      values (${ctx.workspaceId}, ${itemId}, ${ids.jobId}, ${ids.competencyId}, 3)`);
    await ctx.tx.execute(sql`
      insert into evidence.code_reading (workspace_id, candidate_id, job_id, competency_id, source_id, status, commit_sha,
        level, findings, "limit", files_read, files_eligible, item_id, updated_at)
      values (${ctx.workspaceId}, ${ids.candidateId}, ${ids.jobId}, ${ids.competencyId}, ${ids.sourceId}, 'read',
        'a1b2c3d4e5f6', 3, ${JSON.stringify([finding])}::jsonb, 'Does not show whether the suite is stable in CI.', 4, 9,
        ${itemId}, now())`);
    return { ...ids, itemId };
  });

const removeReading = (itemId: string) =>
  asAp(async (ctx) => {
    await ctx.tx.execute(sql`delete from evidence.code_reading where item_id = ${itemId}`);
    await ctx.tx.execute(sql`delete from evidence.competency_link where item_id = ${itemId}`);
    await ctx.tx.execute(sql`delete from evidence.item where id = ${itemId}`);
  });

// AIV-P1-195 Scenarios: the reading shows its basis, sources and limit, and the cited lines open at the commit.
test(`Scenario: The code reading shows its cited lines, files read and limit on the profile`, async ({ page }) => {
  const reading = await saraReading();
  try {
    await signIn(page, { email: AP });
    await page.goto(`/app/candidates/${reading.candidateId}?job=${reading.jobId}`);
    const card = page.getByRole('article', { name: reading.competency });
    await card.getByRole('button', { name: `Show the evidence for ${reading.competency}` }).click();
    const block = card.getByRole('region', { name: /AI reading of code/ });
    for (const text of [
      'Level 3 of 5',
      'Sent by the candidate',
      'Medium',
      'Files read: 4 of 9 eligible, at commit a1b2c3d',
      'Does not show whether the suite is stable in CI.',
      'An AI reading of the code, not a verified result. A person decides.',
    ])
      await expect(block).toContainText(text);
    const link = block.getByRole('link', { name: /checkout\.spec\.ts, lines 41–44/ });
    await link.focus();
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(link).toHaveAttribute('href', /\/blob\/a1b2c3d4e5f6\/tests\/checkout\.spec\.ts#L41-L44$/);
    expect(page.url()).not.toContain('checkout.spec');
    await expectAccessible(page);
  } finally {
    await removeReading(reading.itemId);
  }
});
