import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { withWorkspace } from '@credalent/db';
import { createDb } from '@credalent/db/client';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { receiveConfirmed } from '../confirmedBatch.ts';
import { databaseUrl } from '../playwright.config.ts';
import { t } from './a11y.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import {
  chooseFromMenu,
  describeJob,
  expectAccessible,
  hydrated,
  interviewMore,
  pickJobTypeAndTitle,
} from './gallery.ts';
import { approvedWorkspace } from './workspaces.ts';

// The recruiter journey, the suite's one walk of the one-job flow (AGENTS.md 2.8, AIV-P1-729; first AIV-P1-165):
// sign in, add a job, approve its rubric, add CVs, their statuses, the ranking, Compare, an evidence request, a profile,
// invite to interview, the Round 1 scorecard, a decision pack, record the decisions, and the print view, axe clean at
// the ranking. It ends on what was stored: the decisions, their audit entries, and one email, the evidence request the
// recruiter sent; nothing else reaches anyone. A change to this flow edits this spec, never adds a second walk. Ayesha is the admin of a fresh approved workspace (made through
// the contracts as workspaces.ts makes one; ops-approvals.spec.ts proves those screens) with no hiring owner, so she
// approves the rubric and records the decision herself, as the pilot runs it. The rubric comes from the fake model
// (ai-fixtures.json, senior-ai-engineer). Reads and assessments are written as the worker leaves them (cv-status.spec.ts).
// CVs arrive through intake's contract: the upload itself, through the Add CVs dialog, is add-cvs-check.spec.ts.

const DESCRIPTION =
  'You will ship and run LLM assistants and retrieval systems that real merchants use every day. You will build ' +
  'the eval sets and retrieval metrics that decide what we ship. You will write production Python services, with ' +
  'tests, and deploy them yourself. You keep latency, cost per request and incidents in check. ' +
  'The assistant answers merchants in Arabic and English.';
const ASSESSED = ['Daniel Novak', 'Priya Nair', 'Maria Santos'] as const;

/** What the journey leaves: every email queued for anyone, the decisions, and who recorded them. */
async function stored(workspaceId: string) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    return await withWorkspace(db, workspaceId, async (tx) => ({
      emails: (await tx.execute<{ template: string }>(sql`select template from notifications.message`)).map(
        (row) => row.template,
      ),
      decisions: (
        await tx.execute<{ decision: string }>(sql`select decision from decisions.decision order by decision`)
      ).map((row) => row.decision),
      recordedBy: (
        await tx.execute<{ actor_id: string }>(sql`select actor_id from audit.entry where action = 'decision.recorded'`)
      ).map((row) => row.actor_id),
    }));
  } finally {
    await db.$client.end();
  }
}

/** Five CVs on the job: three read and assessed from cited evidence, one still being read, one whose read failed. */
async function addCvs(workspaceId: string, userId: string, jobId: string) {
  const stamp = Date.now();
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const jobs = createJobs(workspaces, audit);
    const applied = createCandidateJobResolver(jobs);
    const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
    const evidence = createEvidence(workspaces, audit, undefined, applied);
    const assessment = createAssessment(workspaces, audit, jobs, undefined, applied);
    await workspaces.withWorkspace({ userId }, workspaceId, async (ctx) => {
      const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, workspaceId, jobId);
      if (!rubric) throw new Error('The rubric was not approved.');
      const [strong, claimed] = rubric.competencies;
      for (const [i, name] of [...ASSESSED, 'Unnamed applicant', 'Unnamed applicant'].entries()) {
        const { personId } = await receiveConfirmed(intake, ctx, {
          jobId,
          person: {
            displayName: name,
            identifiers: [{ type: 'cv_hash', value: `${stamp}${i}`.padStart(64, '0') }],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        });
        if (i >= ASSESSED.length) {
          // As the worker leaves a CV it is reading, and one it could not read.
          const fileId = crypto.randomUUID();
          await ctx.tx.execute(sql`insert into files.file (id, workspace_id, purpose, content_type, file_name,
            size_bytes, status, blob_path, uploaded_by, created_at) values (${fileId}, ${workspaceId}, 'cv',
            'application/pdf', ${`cv-${i}.pdf`}, 2048, 'clean', ${`cvs/w/${workspaceId}/${fileId}`}, ${userId}, now())`);
          const { sourceId } = await evidence.requestCvParse(ctx, { candidateId: personId, fileId, synthetic: true });
          await ctx.tx.execute(
            sql`update evidence.cv_parse set status = ${i === 3 ? 'pending' : 'failed'} where source_id = ${sourceId}`,
          );
          continue;
        }
        for (const [competency, level, kind] of [
          [strong, 5 - i, 'repository'],
          [claimed, 4, 'cv'],
        ] as const)
          await evidence.recordEvidence(ctx, {
            candidateId: personId,
            source: {
              kind,
              label: kind === 'cv' ? 'CV' : 'rag-service',
              url: kind === 'cv' ? null : 'https://code.credalent.example/candidate/rag-service',
              blobFileId: null,
              capturedAt: new Date('2026-11-10T08:00:00.000Z'),
              checkedAt: kind === 'cv' ? null : new Date('2026-11-12T08:00:00.000Z'),
              checkMethod: kind === 'cv' ? null : 'Commit history',
            },
            items: [
              {
                excerpt: kind === 'cv' ? 'raised answer accuracy from 71% to 88%' : 'authored 301 of 340 commits',
                excerptSpan: null,
                provenance: kind === 'cv' ? 'claim' : 'corroborated',
                strength: kind === 'cv' ? 'supporting' : 'strong',
                limit: kind === 'cv' ? 'A claim until a second source supports it.' : 'Shows the code, not its use.',
                competencies: [{ jobId, competencyId: competency?.id ?? '', level }],
              },
            ],
            synthetic: true,
          });
        await assessment.assessCandidate(ctx, {
          candidateId: personId,
          jobId,
          rubric: { versionId: rubric.id, competencies: rubric.competencies },
          evidence: await evidence.listEvidenceForCandidate(ctx, personId, jobId),
        });
        // An address, so the evidence request can be emailed.
        await ctx.tx.execute(
          sql`update candidates.person set emails = array[${`applicant${i}.${stamp}@example.com`}] where id = ${personId}`,
        );
        // Maria's request is drafted, as the Evidence page drafts one for a candidate with a claim to back.
        if (name === ASSESSED[2]) {
          const draft = await evidence.createDraftRequest(ctx, { candidateId: personId, jobId });
          await evidence.saveRequestMessage(
            ctx,
            draft.id,
            'Hi Maria, could you share the work behind the accuracy figure?',
          );
        }
      }
    });
  } finally {
    await db.$client.end();
  }
}

/** Maria answers her request, and the worker's notification is written as its handler writes it: no worker runs here. */
async function answerAndNotify(workspaceId: string, userId: string, jobId: string) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    await withWorkspace(db, workspaceId, async (tx) => {
      const [request] = await tx.execute<{ candidate_id: string }>(
        sql`update evidence.request set status = 'answered' where job_id = ${jobId} and status <> 'draft'
          returning candidate_id`,
      );
      await tx.execute(sql`insert into notifications.notification (id, workspace_id, user_id, kind, subject, group_key,
          count, job_id, candidate_id, created_at, updated_at)
        values (gen_random_uuid(), ${workspaceId}, ${userId}, 'needs_you', 'proof_answered',
          ${`proof_answered:${jobId}`}, 1, ${jobId}, ${request?.candidate_id ?? null}, now(), now())`);
    });
  } finally {
    await db.$client.end();
  }
}

const table = (page: Page) => page.getByRole('table', { name: t('ranking.caption') });
const row = (page: Page, name: string) => table(page).getByRole('row').filter({ hasText: name });
const preview = (page: Page) => page.getByRole('dialog', { name: /^Preview: / });
/**
 * Presses Enter on `target` until `then` holds: a key press before the page hydrates is lost. A slow action may land
 * after the attempt gave up, taking `target` away (a save that navigates), so a retry presses only while it is there.
 */
async function press(target: ReturnType<Page['getByRole']>, then: () => Promise<void>) {
  await expect(async () => {
    if (await target.isVisible()) {
      await target.focus();
      await target.page().keyboard.press('Enter');
    }
    await then();
  }).toPass();
}

test('The recruiter journey: a job from its description to recorded decisions, with axe clean', async ({ page }) => {
  // The whole path in one test; 90 s ran out at the ranking's "Add 2 to the pack" confirm (run 46193618103).
  test.setTimeout(180_000);
  const stamp = Date.now();
  const admin = `ayesha+journey-${stamp}@example.com`;
  const { workspaceId, creatorUserId } = await approvedWorkspace(admin, `Journey ${stamp}`);
  const title = `Pilot AI Engineer ${stamp}`;
  expect(await stored(workspaceId)).toEqual({ emails: [], decisions: [], recordedBy: [] });

  // Sign in, to My desk.
  await page.goto('/sign-in');
  await signIn(page, { email: admin });
  await expect(page).toHaveURL(/\/app$/);
  // AIV-P1-266: a new workspace's desk greets her, needs nothing from her yet and leads with Add a job.
  await expect(page.getByRole('heading', { level: 1, name: 'My desk' })).toBeVisible();
  // Scoped to the content: while the desk streams in, React holds a hidden second copy outside it.
  await expect(page.locator('#content').getByText(/^\w+day \d{1,2} \w+\. Nothing needs you today\.$/)).toBeVisible();

  // Add a job: the fake model drafts its competencies, then Job saved.
  await page.goto('/app/jobs/new');
  await describeJob(page);
  await pickJobTypeAndTitle(page, title);
  await page.getByLabel(t('jobNew.description')).fill(DESCRIPTION);
  await page.getByRole('button', { name: t('jobNew.submit') }).click();
  await expect(page.getByRole('button', { name: new RegExp(`^${t('jobDraft.suggestsTitle')}`) })).toBeVisible();
  // The save moves to the job's scoring guide, which says "Job saved" once (AIV-P1-481).
  await press(page.getByRole('button', { name: t('forms.save'), exact: true }), () =>
    expect(page.getByRole('status').filter({ hasText: t('jobNew.saved') })).toBeFocused({ timeout: 2000 }),
  );
  await page.waitForURL(/\/rubric$/);

  // Job and rubric: approve version 1 herself, after the preview, with a reason.
  const jobId = /\/app\/jobs\/([0-9a-f-]{36})\/rubric$/.exec(new URL(page.url()).pathname)?.[1] ?? '';
  expect(jobId).not.toBe('');
  const card = page.getByRole('dialog', { name: t('rubric.decide.previewTitle', { version: 1 }) });
  await press(page.getByRole('button', { name: t('rubric.decide.approve') }), () =>
    expect(card).toBeVisible({ timeout: 1000 }),
  );
  await card.getByRole('textbox', { name: t('rubric.decide.reason') }).fill('Matches the job description');
  await card.getByRole('button', { name: t('rubric.decide.confirmApprove') }).click();
  await expect(page.getByRole('status').filter({ hasText: t('rubric.decide.approved', { version: 1 }) })).toBeVisible();

  // Jobs lists it, approved.
  await page.goto('/app/jobs');
  await expect(page.getByRole('link', { name: title })).toBeVisible();

  // Add CVs: the dialog from the job header, then the CVs arrive.
  await page.goto(`/app/jobs/${jobId}/candidates`);
  const dialog = page.getByRole('dialog', { name: t('addApplicants.title') });
  await press(page.getByRole('button', { name: t('addApplicants.open') }), () =>
    expect(dialog).toBeVisible({ timeout: 1000 }),
  );
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await addCvs(workspaceId, creatorUserId, jobId);

  // Statuses and the ranking: the assessed in the table (and Select all), the two CVs not assessed yet named under it,
  // each with its own status; nobody is rejected.
  await page.reload();
  await expect(table(page).getByRole('checkbox', { name: /^Select / })).toHaveCount(ASSESSED.length + 1);
  const notAssessed = page.getByRole('table', { name: t('ranking.notAssessed.label') }).getByRole('row');
  await expect(notAssessed.filter({ hasText: t('evidence.cvStatus.pending') })).toHaveCount(1);
  await expect(notAssessed.filter({ hasText: t('evidence.cvStatus.failed') })).toHaveCount(1);
  for (const name of ASSESSED) await expect(row(page, name)).toBeVisible();
  await expect(row(page, ASSESSED[0])).toContainText(/\d+/);
  await expectAccessible(page);

  // Compare Daniel and Priya.
  // A tick made before hydration is undone by it, so the person drops out of the selection.
  await hydrated(table(page).getByRole('checkbox', { name: t('ranking.bulk.selectRow', { name: ASSESSED[0] }) }));
  for (const name of ASSESSED.slice(0, 2))
    await expect(() =>
      table(page)
        .getByRole('checkbox', { name: t('ranking.bulk.selectRow', { name }) })
        .check({ timeout: 1000 }),
    ).toPass();
  await page
    .getByRole('region', { name: t('ranking.bulk.label') })
    .getByRole('button', { name: t('ranking.bulk.compare.ready') })
    .click();
  await page.waitForURL(/\/compare\?/);
  await expect(page.getByRole('heading', { level: 2, name: t('compare.title') })).toBeVisible();

  // Ask Maria for evidence of her claim, from the job's Evidence page: a preview first, then one request is sent.
  await page.goto(`/app/jobs/${jobId}/evidence`);
  const tick = page.getByRole('checkbox', { name: `Select ${ASSESSED[2]}` });
  await hydrated(tick);
  await expect(() => tick.check({ timeout: 1000 })).toPass();
  const asking = page.getByRole('dialog', { name: /^Preview: evidence request/ });
  await press(page.getByRole('button', { name: 'Request evidence (1)' }), () =>
    expect(asking).toBeVisible({ timeout: 1000 }),
  );
  await asking
    .getByRole('textbox', { name: 'Reason, recorded in the audit log' })
    .fill('Her accuracy claim has no source');
  await asking.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText(`Evidence request sent to ${ASSESSED[2]}.`, { exact: false })).toBeVisible();

  // Daniel at a glance (AIV-P1-264): his match, the suggestion and the proof behind it, from the ranking.
  await page.goto(`/app/jobs/${jobId}/candidates`);
  const daniel = row(page, ASSESSED[0]).getByRole('link', { name: ASSESSED[0] });
  await hydrated(daniel);
  await daniel.click();
  await expect(page.getByRole('heading', { level: 1, name: ASSESSED[0], exact: true })).toBeVisible();
  const glance = page.getByRole('region', { name: t('evidenceProfile.simple.summary') });
  await expect(glance.getByRole('img', { name: /backed by evidence/ })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: t('againstNeed.title') })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: t('evidenceProfile.simple.detail') })).toBeVisible();

  // Invite him to interview, after the preview.
  await press(glance.getByRole('button', { name: t('evidenceProfile.simple.invite') }), () =>
    expect(preview(page)).toBeVisible({ timeout: 1000 }),
  );
  await expect(preview(page)).toContainText(t('ranking.choose.consequence'));
  await preview(page)
    .getByRole('textbox', { name: t('ranking.choose.reason') })
    .fill('Strong first read');
  await preview(page)
    .getByRole('button', { name: t('ranking.choose.confirm', { count: 1 }) })
    .click();
  await expect(page.getByText(t('ranking.choose.done', { count: 1 }))).toBeVisible();

  // Interviews lists him; his Round 1 scorecard, rated and submitted.
  await page.goto('/app/interviews?show=list');
  const interviews = page.getByRole('table', { name: t('interviews.caption') });
  await expect(interviews.getByRole('row').filter({ hasText: ASSESSED[0] })).toBeVisible();
  // Not booked yet, so Schedule is the row's main action and Start interview is in its "More actions" menu (AIV-P1-694).
  await chooseFromMenu(page, interviewMore(interviews, ASSESSED[0]), t('interviews.startFor', { name: ASSESSED[0] }));
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: t('scorecard.title', { name: ASSESSED[0], round: t('interviews.roundNumber', { n: 1 }) }),
    }),
  ).toBeVisible();
  const clearly = page.getByRole('radio', { name: t('scorecard.ratings.clearly_shown') }).first();
  await hydrated(clearly);
  await expect(async () => {
    await clearly.focus();
    await page.keyboard.press('Space');
    await expect(clearly).toBeChecked({ timeout: 500 });
  }).toPass();
  await page.getByLabel(t('scorecard.note')).first().fill('Walked through the eval set he built');
  // One competency rated of the job’s scoring guide: the rest stay gaps once the person confirms it (AIV-P1-172).
  const competencies = await page
    .getByRole('navigation', { name: t('scorecard.list.title') })
    .getByRole('list')
    .first()
    .getByRole('button')
    .count();
  expect(competencies).toBeGreaterThan(1);
  // Submitting is the review stage (AIV-P1-716).
  await page
    .getByRole('radiogroup', { name: t('scorecard.tabs.label') })
    .getByText(t('scorecard.tabs.review'))
    .click();
  const submit = page.getByRole('button', { name: t('scorecard.submit') });
  // The autosave disables Submit while it saves.
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page.getByRole('alert').filter({ hasText: t('scorecard.unrated.submitAnyway') })).toContainText(
    t('scorecard.unrated.ask', { count: competencies - 1, of: competencies, missing: 'recommendation' }),
  );
  await page.getByRole('button', { name: t('scorecard.unrated.submitAnyway') }).click();
  await page.getByRole('button', { name: t('scorecard.confirm.confirm') }).click();
  const submitted = page.getByRole('status').filter({ hasText: t('scorecard.outcome.updated', { name: ASSESSED[0] }) });
  await expect(submitted).toBeVisible();

  // A decision pack of Daniel and Priya, from the ranking, after the preview.
  await page.goto(`/app/jobs/${jobId}/candidates`);
  // A tick made before hydration is undone by it, so the person drops out of the selection.
  await hydrated(table(page).getByRole('checkbox', { name: t('ranking.bulk.selectRow', { name: ASSESSED[0] }) }));
  for (const name of ASSESSED.slice(0, 2))
    await expect(() =>
      table(page)
        .getByRole('checkbox', { name: t('ranking.bulk.selectRow', { name }) })
        .check({ timeout: 1000 }),
    ).toPass();
  await page
    .getByRole('region', { name: t('ranking.bulk.label') })
    .getByRole('button', { name: t('ranking.bulk.pack') })
    .click();
  await preview(page)
    .getByRole('textbox', { name: t('ranking.pack.name') })
    .fill('Round 2 shortlist');
  await preview(page)
    .getByRole('textbox', { name: t('ranking.pack.reason') })
    .fill('Both for the hiring decision');
  await preview(page)
    .getByRole('button', { name: t('ranking.pack.confirm', { count: 2 }) })
    .click();
  const openLink = page.getByRole('link', { name: t('ranking.pack.open') });
  await hydrated(openLink);
  await openLink.click();
  const packTitle = t('decisionPack.title', { name: 'Round 2 shortlist', job: title });
  await expect(page.getByRole('heading', { level: 2, name: packTitle })).toBeVisible();

  // Record the decision: she decides each member directly, after a preview (AIV-P1-217).
  // Every member gets a decision: Daniel advances, Priya is held. The radios sit visually hidden under their labels.
  for (const [name, option] of [
    [ASSESSED[0], 'advance'],
    [ASSESSED[1], 'hold'],
  ] as const) {
    const radio = page
      .getByRole('radiogroup', { name: t('decisionPack.record.legend', { name }) })
      // AIV-P1-287: his Round 1 interview is held, so "Advance" names Round 2 (the built-in rounds have no names).
      .getByRole('radio', {
        name: t(`decisionPack.record.options.${option}`, { round: t('interviews.roundNumber', { n: 2 }) }),
      });
    await expect(radio).toBeEnabled();
    await hydrated(radio);
    await expect(async () => {
      await radio.focus();
      await page.keyboard.press('Space');
      await expect(radio).toBeChecked({ timeout: 250 });
    }).toPass();
  }
  await page.getByRole('button', { name: t('decisionPack.record.submit'), exact: true }).click();
  const recording = page.getByRole('dialog', { name: t('decisionPack.record.preview.title', { count: 2 }) });
  // AIV-P1-272: a starting reason, copied on request into each candidate's own reason.
  await recording
    .getByRole('textbox', { name: t('decisionPack.record.preview.starting') })
    .fill('Strongest inspected evaluation work');
  await recording.getByRole('button', { name: t('decisionPack.record.preview.copy') }).click();
  await recording.getByRole('button', { name: t('decisionPack.record.preview.confirm', { count: 2 }) }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Decisions recorded by you/ })).toBeVisible();

  // The print hand-off: the preview as the hiring owner sees it, printed with no controls.
  const openPreviewLink = page.getByRole('link', { name: t('decisionPack.openPreview') });
  await hydrated(openPreviewLink);
  await openPreviewLink.click();
  const shortlist = page.getByRole('article', { name: packTitle });
  await expect(shortlist).toBeVisible();
  // AIV-P1-551: the client's report, one row per person; "Review" opens their details.
  await expect(shortlist.getByRole('button', { name: `Review ${ASSESSED[0]}` })).toBeVisible();

  // AIV-P2-180, AIV-P2-181: Maria's answer shows on the bell, its button opens her profile, and the page lists it.
  await answerAndNotify(workspaceId, creatorUserId, jobId);
  await page.goto('/app');
  const bell = page.getByRole('button', { name: 'Notifications, 1 thing needs you' });
  await hydrated(bell);
  const panel = page.getByRole('dialog', { name: t('bell.title') });
  await press(bell, () => expect(panel).toBeVisible({ timeout: 1000 }));
  const answer = panel.getByRole('listitem').filter({ hasText: `${ASSESSED[2]} sent evidence` });
  await expect(answer).toBeVisible();
  await expectAccessible(page);
  await answer.getByRole('link', { name: 'See it' }).click();
  await expect(page.getByRole('heading', { level: 1, name: ASSESSED[2], exact: true })).toBeVisible();
  await press(bell, () => expect(panel).toBeVisible({ timeout: 1000 }));
  await panel.getByRole('link', { name: t('bell.seeAll') }).click();
  await expect(page).toHaveURL(/\/app\/notifications$/);
  await expect(page.getByRole('heading', { level: 1, name: t('bell.title') })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: `${ASSESSED[2]} sent evidence` })).toBeVisible();
  await expectAccessible(page);

  // Stored: both decisions, each recorded by her, and one email in all, the evidence request she sent.
  // SAFETY: mutation check: queueDecisionEmail emailing the approver of a draft never sent -> this test failed (a "rubric-approved" email beside the request)
  const left = await stored(workspaceId);
  expect(left.decisions).toEqual(['advance', 'hold']);
  expect(left.recordedBy).toEqual([creatorUserId, creatorUserId]);
  expect(left.emails).toEqual(['evidence-request']);
});
