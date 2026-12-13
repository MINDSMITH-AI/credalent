import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb } from '@credalent/db/client';
import { portalPath } from '@credalent/evidence';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { ACCENTS, type Accent, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { BrowserContext, Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, openGallery, themes } from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// AIV-P2-079, a J2 step: Sara opens her evidence upload link and sees the workspace that asked her: "Gulf Talent
// Partners", its tile and "powered by Credalent", the link in its accent; a dead link shows Credalent's header and no
// workspace. Its own workspace, so no other spec's pages change. Serial: each test saves the branding it reads.
// shortcut: the stored logo id names no uploaded file here, so its image is a 404: the page draws it from the link
// (`/r/<token>/logo`), whose bytes and headers are logo/route.test.ts and whose workspace scope is
// tests/integration/src/evidence-portal.test.ts. This harness has Azurite since AIV-P1-214; upload a real logo here
// with the branding logo step (see branding.spec.ts).
test.describe.configure({ mode: 'serial' });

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

const saveBranding = (accent: Accent, logoFileId: string | null = null) =>
  asAdmin((ctx, workspaces) => workspaces.saveBranding(ctx, { name, accent, logoFileId }));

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

async function open(page: Page, context: BrowserContext, baseURL: string | undefined, theme: string, path: string) {
  await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

/** No element of the page carries an accent but the header's tile and link. */
const accentOutsideHeader = (page: Page) =>
  page.locator(`main ${ACCENTS.map((a) => `[class*="accent-${a}"]`).join(', main ')}`);

/** A token's computed colour as the browser resolves it (`rgb(...)`), so a button can be compared with it. */
const tokenColour = (page: Page, variable: string) =>
  page.evaluate((cssVar) => {
    const probe = document.createElement('i');
    probe.style.color = `var(${cssVar})`;
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, variable);

/** Elements of the page body, but buttons, links and fields, whose computed colour is the accent's (ADR-016 point 1). */
const takingAccent = (page: Page, accent: string) =>
  page.evaluate((colour) => {
    // The ink accent is the text colour itself (--accent-ink equals --text), so text is skipped for it: its button check
    // and background and border checks stand.
    const ink = (() => {
      const probe = document.createElement('i');
      probe.style.color = 'var(--text)';
      document.body.append(probe);
      const text = getComputedStyle(probe).color;
      probe.remove();
      return text === colour;
    })();
    const bad: string[] = [];
    for (const el of document.querySelectorAll('main *:not(button, a, input, select, textarea, svg, path)')) {
      const css = getComputedStyle(el);
      // An element with no border still computes border-top-color as currentcolor, so only a drawn border counts.
      const border = css.borderTopWidth === '0px' ? '' : css.borderTopColor;
      if ([ink ? '' : css.color, css.backgroundColor, border].includes(colour)) bad.push(el.tagName.toLowerCase());
    }
    return bad;
  }, accent);

for (const theme of themes)
  test(`Scenario: The upload page: the logo, the name and "powered by Credalent", the link in Deep teal (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await saveBranding('teal', crypto.randomUUID());
    await open(page, context, baseURL, theme, portalPath(token));
    const banner = page.getByRole('banner');
    await expect(banner.getByRole('img', { name: `${name} logo` })).toHaveAttribute('src', `${portalPath(token)}/logo`);
    await expect(banner.getByText(name, { exact: true })).toBeVisible();
    const link = banner.getByRole('link', { name: 'powered by Credalent' });
    await expect(link).toHaveClass(/\btext-accent-teal\b/);
    await expect(link).toHaveAttribute('href', '/');
    await expect(banner.getByText('Evidence request · Senior AI Engineer')).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Sara, show us the work behind one thing you told us' }),
    ).toBeVisible();
    // Nothing about the workspace is in the address: the token is the only thing the page reads.
    expect(page.url()).toBe(`${baseURL}${portalPath(token)}`);
    await expectAccessible(page);
  });

for (const theme of themes)
  test(`Scenario: Accent never touches evidence or scores: the claim keeps the highlighter on every accent (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    for (const accent of ACCENTS) {
      await saveBranding(accent);
      await open(page, context, baseURL, theme, portalPath(token));
      const tile = page.getByRole('banner').getByRole('img', { name: `${name} logo` });
      await expect(tile).toHaveText('GT');
      await expect(tile).toHaveClass(new RegExp(`\\bbg-accent-${accent}\\b`));
      await expect(page.getByRole('link', { name: 'powered by Credalent' })).toHaveClass(
        new RegExp(`\\btext-accent-${accent}\\b`),
      );
      await expect(page.getByRole('main').locator('mark').filter({ hasText: CLAIM })).toHaveClass(/\bbg-hl\b/);
      // The accent sets the primary button and nothing else in the body; a mark, status chip or score in it would fail.
      const colour = await tokenColour(page, `--accent-${accent}`);
      await expect(page.getByRole('button', { name: 'Send to the hiring team' })).toHaveCSS('background-color', colour);
      expect(await takingAccent(page, colour)).toEqual([]);
      await expect(accentOutsideHeader(page)).toHaveCount(0);
      await expectAccessible(page);
    }
  });

// The accent does not leak: an app primary button, outside the portal, stays Credalent's cobalt action colour.
for (const theme of themes)
  test(`Scenario: An app primary button stays cobalt (${theme})`, async ({ page }) => {
    await openGallery(page, theme);
    const button = page.locator('button.bg-action.shadow-action').first();
    await expect(button).toHaveCSS('background-color', await tokenColour(page, '--action'));
    if (theme === 'light') await expect(button).toHaveCSS('background-color', 'rgb(49, 90, 235)'); // #315AEB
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
