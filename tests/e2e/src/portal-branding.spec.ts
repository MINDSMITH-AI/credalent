import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb } from '@credalent/db/client';
import { portalPath } from '@credalent/evidence';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { ACCENTS, type Accent, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { expect, test } from './csp.ts';
import { expectAccessible } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P2-079, a J2 step: a dead upload link shows Credalent's header and no workspace, whatever its address names. The
// branded page itself is PortalPage.test.tsx, the branding's scope tests/integration/src/evidence-portal.test.ts and
// logo/route.test.ts. Its own workspace, so no other spec's pages change.
const CLAIM = 'I built a Gulf Arabic evaluation set for our assistant.';
// AIV-P1-346: a dead link is a 404 with one neutral line, whatever the reason.
const GONE = 'Ask the person who sent it for a new link.';
let workspaceId: string;
let creatorUserId: string;
let name: string;
let token: string;

/** Runs `work` as the workspace's admin, on a connection of its own. */
async function asAdmin<T>(work: (ctx: WorkspaceContext, workspaces: WorkspacesContract) => Promise<T>) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const workspaces = createWorkspaces(db, createAudit(db));
    return await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, (ctx) => work(ctx, workspaces));
  } finally {
    await db.$client.end();
  }
}

const saveBranding = (accent: Accent, logoFileId: string) =>
  asAdmin((ctx, workspaces) => workspaces.saveBranding(ctx, { name, accent, logoFileId, brandColor: null }));

test.beforeAll(async () => {
  const stamp = Date.now();
  name = `Gulf Talent Partners ${stamp}`;
  ({ workspaceId, creatorUserId } = await approvedWorkspace(`alex+portal-brand-${stamp}@example.com`, name));
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const evidence = createEvidence(workspaces, audit, undefined, createCandidateJobResolver(jobs));
    token = await workspaces.withWorkspace({ userId: creatorUserId }, workspaceId, async (ctx) => {
      const job = await jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Senior AI Engineer, synthetic e2e job for the branded upload page.',
        synthetic: true,
      });
      const saved = await jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships reliable AI features.',
        competencies: [
          {
            name: 'Arabic and bilingual NLP',
            evidenceExpected: 'Evidence of Arabic and bilingual NLP',
            weightPercent: 100,
            levelNeeded: 3,
            type: 'mandatory',
            origin: 'from_description',
          },
        ],
      });
      const sent = await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, workspaceId, job.id);
      if (!rubric) throw new Error('The rubric was not approved.');
      const { personId } = await receiveConfirmed(intake, ctx, {
        jobId: job.id,
        person: {
          displayName: 'Sara Al Qahtani',
          identifiers: [{ type: 'cv_hash', value: `${stamp}`.padStart(64, '0') }],
          synthetic: true,
        },
        source: 'linkedin',
        fileIds: [crypto.randomUUID()],
      });
      await evidence.recordEvidence(ctx, {
        candidateId: personId,
        source: {
          kind: 'cv',
          label: 'CV',
          url: null,
          blobFileId: null,
          capturedAt: new Date('2026-11-14T08:00:00.000Z'),
          checkedAt: null,
          checkMethod: null,
        },
        items: [
          {
            excerpt: CLAIM,
            excerptSpan: null,
            provenance: 'claim',
            strength: 'supporting',
            limit: 'A claim until a document or a second source supports it.',
            competencies: [{ jobId: job.id, competencyId: rubric.competencies[0]?.id ?? '', level: 3 }],
          },
        ],
        synthetic: true,
      });
      const draft = await evidence.createDraftRequest(ctx, { candidateId: personId, jobId: job.id });
      const { portalToken } = await evidence.sendRequest(
        ctx,
        draft.id,
        { message: 'Hi, a link please.', reason: 'Synthetic: missing evidence', followUp: false },
        async () => ({ messageId: crypto.randomUUID() }),
      );
      return portalToken;
    });
  } finally {
    await db.$client.end();
  }
});

// The ticket's safety test: the address may name a workspace, but only the token decides the branding, and a dead
// token decides none.
// SAFETY: mutation check: resolved the branding from `?workspace=` instead of the token, on every page -> this test failed
test('Scenario: An expired or unknown token: the expiry message with Credalent branding, and no workspace', async ({
  page,
}) => {
  await saveBranding('teal', crypto.randomUUID());
  await asAdmin((ctx) =>
    ctx.tx.execute(sql`update evidence.portal_token set expires_at = now() - interval '1 day'
      where token_hash = encode(sha256(${token}::bytea), 'hex')`),
  );
  for (const link of [portalPath(token), portalPath('A'.repeat(43))]) {
    await page.goto(`${link}?workspace=${workspaceId}&accent=teal`);
    await expect(page.getByText(GONE)).toBeVisible();
    await expect(page.getByRole('banner')).toContainText('Credalent');
    expect(await page.locator('body').innerText()).not.toMatch(/Gulf Talent Partners|powered by|Sara|Senior AI/);
    await expect(page.getByRole('img', { name: /logo$/ })).toHaveCount(0);
    await expect(page.locator(ACCENTS.map((a) => `[class*="accent-${a}"]`).join())).toHaveCount(0);
    // The link's logo route answers nothing for a dead link.
    expect((await page.request.get(`${link}/logo`)).status()).toBe(404);
  }
  await expectAccessible(page);
});
