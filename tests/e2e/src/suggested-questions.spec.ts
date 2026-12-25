import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { fitLine, inDemo, seededRank } from './demo.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P1-113 and AIV-P1-046 (questions for the weakest areas, each citing its source, with the AI stubbed so the
// wording here is the fixture's), a step of J2: suggested interview questions, shown since AIV-P1-264 as Simple mode's "Ask in the
// interview" (board S.4): the two weakest areas. In AP's workspace "Demo" (seed.ts) Sara Al Qahtani has two gaps on
// Senior AI Engineer: "Product judgement", proven below the job's need by a
// submitted repository, and "Arabic and bilingual NLP", a claim from the Round 1 notes. The model is stubbed at the
// port: ai-fixtures.json answers the prompt that starts "Suggest interview questions for the gaps below." with two
// questions for each. How a claim and inspected work are drawn is SuggestedQuestions.test.tsx; who may read the stored set
// is tests/integration/src/decisions.test.ts.
const AP = 'ap@example.com';
const SARA = 'Sara Al Qahtani';

/** Opens a candidate's profile from Senior AI Engineer's ranking by keyboard. */
async function openProfile(page: Page, name: string) {
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  await expect(page).toHaveTitle('Ranking · Senior AI Engineer · Credalent');
  await page.getByRole('table', { name: 'Ranked candidates' }).getByRole('link', { name, exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

const block = (page: Page) => page.getByRole('region', { name: 'Ask in the interview' });

test('Scenario: Questions for each gap, each cited, and her score, stage and rank are unchanged', async ({ page }) => {
  await signIn(page, { email: AP });
  await openProfile(page, SARA);
  const suggest = block(page).getByRole('button', { name: 'Suggest interview questions' });
  // A retry, or a local database an earlier run left, already holds the stored set: it is shown with no button, and
  // every assertion below holds for it as well.
  if (await suggest.isVisible()) await suggest.click();
  const product = block(page).getByRole('region', { name: 'Product judgement' });
  await expect(product.getByRole('listitem')).toHaveCount(2);
  await expect(product.getByRole('listitem').first()).toContainText(
    'Source: code.credalent.example/…/fastapi-ml-serve',
  );
  await expect(block(page).getByRole('region', { name: 'Arabic and bilingual NLP' }).getByRole('listitem')).toHaveCount(
    2,
  );
  await expectAccessible(page);
  // Guidance only (AGENTS.md 1.5): the fit line, with her score and rank, and her stage read as before.
  await expect(page.getByText(await fitLine(SARA, await seededRank(1)), { exact: true })).toBeVisible();
  await expect(page.getByText('Senior AI Engineer · Round 1 complete', { exact: true })).toBeVisible();
});

const WHY = 'Why a 3-second fixed sleep in the checkout spec, and what would you wait on instead?';

/**
 * A stored set whose question cites lines of Sara's repository, as "Suggest interview questions" stores one (AIV-P1-191),
 * on her latest result for the job; what was stored before comes back with `restore`. Who writes such a set, and what it
 * may cite, is modules/assessment and tests/integration/src/assessment.test.ts.
 */
async function saraCodeQuestion() {
  return inDemo(async (tx) => {
    await tx.execute(sql`select set_config('app.job_scope', 'all', true)`);
    const [ids] = await tx.execute<{
      candidateId: string;
      jobId: string;
      resultId: string;
      competencyId: string;
      sourceId: string;
      interviewId: string;
      workspaceId: string;
    }>(sql`
      select r.candidate_id as "candidateId", r.job_id as "jobId", r.id as "resultId", c.id as "competencyId",
        s.id as "sourceId", i.id as "interviewId", r.workspace_id as "workspaceId"
      from assessment.result r
      join candidates.person p on p.id = r.candidate_id
      join jobs.job j on j.id = r.job_id
      join jobs.competency c on c.rubric_version_id = r.rubric_version_id and c.name = 'Product judgement'
      join evidence.source s on s.candidate_id = p.id and s.kind = 'repository' and s.label like '%fastapi-ml-serve%'
      join interviews.interview i on i.candidate_id = p.id and i.job_id = j.id and i.round = 1
      where p.display_name = ${SARA} and j.title = 'Senior AI Engineer'
      order by r.assessed_at desc limit 1`);
    if (!ids) throw new Error('The seed has no repository, result or interview of Sara on this job.');
    const [before] = await tx.execute<{ gaps: string }>(
      sql`select gaps::text as gaps from assessment.suggested_questions where result_id = ${ids.resultId}`,
    );
    const code = [
      { sourceId: ids.sourceId, path: 'tests/checkout.spec.ts', commitSha: 'a1b2c3d', startLine: 41, endLine: 44 },
    ];
    const question = {
      text: WHY,
      strongAnswer: 'Names what it waits for.',
      weakAnswer: 'Cannot say.',
      citations: [],
      code,
    };
    const gaps = JSON.stringify([{ competencyId: ids.competencyId, questions: [question] }]);
    await tx.execute(sql`
      insert into assessment.suggested_questions (result_id, workspace_id, prompt_version, gaps, created_at)
      values (${ids.resultId}, ${ids.workspaceId}, 'assessment.suggestQuestions@9', ${gaps}::jsonb, now())
      on conflict (result_id) do update set gaps = excluded.gaps`);
    const restore = () =>
      inDemo(async (later) => {
        await later.execute(
          before
            ? sql`update assessment.suggested_questions set gaps = ${before.gaps}::jsonb where result_id = ${ids.resultId}`
            : sql`delete from assessment.suggested_questions where result_id = ${ids.resultId}`,
        );
      });
    return { ...ids, restore };
  });
}

test('Scenario: A question cites the exact lines of her code, on the profile and the scorecard', async ({ page }) => {
  const seeded = await saraCodeQuestion();
  try {
    await signIn(page, { email: AP });
    const cites = async (scope: Page | ReturnType<typeof block>) => {
      await expect(scope.getByText(WHY)).toBeVisible();
      const link = scope.getByRole('link', { name: /checkout\.spec\.ts, lines 41–44/ });
      await link.focus();
      await expect(link).toBeFocused();
      await expect(link).toHaveAttribute('href', /\/blob\/a1b2c3d\/tests\/checkout\.spec\.ts#L41-L44$/);
      await expect(link).toHaveAttribute('target', '_blank');
    };
    await page.goto(`/app/candidates/${seeded.candidateId}?job=${seeded.jobId}`);
    await cites(block(page));
    await expectAccessible(page);
    await page.goto(`/app/interviews/${seeded.interviewId}`);
    await cites(page);
    await expectAccessible(page);
  } finally {
    await seeded.restore();
  }
});
