import { portalPath, questionSchema } from '@credalent/evidence';
import { createApprovedRubricReads } from '@credalent/jobs/composition';
import { sql } from 'drizzle-orm';
import { expectAccessible } from './gallery.ts';
import { expect, test } from './csp.ts';
import { asAp, statusOf } from './portalRequest.ts';

// AIV-P2-163 layer (b), a step of J2: Youssef Aziz answers the recruiter's own questions and a work sample on the upload
// page, with no account. Each test sends him a fresh request with questions as AP would (the module's calls) and opens
// its link. The file and the never-evidence checks are proven against PostgreSQL in
// tests/integration/src/request-questions.test.ts.
const DIALECTS = 'Which Gulf Arabic dialects have you evaluated?';
const TASK = 'Design an eval for a merchant assistant';

const question = (over: Record<string, unknown>) =>
  questionSchema.parse({
    id: crypto.randomUUID(),
    type: 'short_text',
    label: DIALECTS,
    help: '',
    required: true,
    options: [],
    competencyId: '',
    task: '',
    minutes: '',
    aiPolicy: '',
    ...over,
  });

/** A fresh request to Youssef with a required question, an optional yes or no and a work sample; its link's token. */
const sendWithQuestions = () =>
  asAp(async (ctx, evidence) => {
    const [ids] = await ctx.tx.execute<{ candidateId: string; jobId: string }>(sql`
      select (select id from candidates.person where display_name = 'Youssef Aziz') as "candidateId",
             (select id from jobs.job where title = 'Senior AI Engineer') as "jobId"`);
    const { candidateId = '', jobId = '' } = ids ?? {};
    const open = await evidence.getOpenRequest(ctx, candidateId, jobId);
    if (open) await evidence.closeRequest(ctx, open.id);
    const draft = await evidence.createDraftRequest(ctx, { candidateId, jobId });
    const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, ctx.workspaceId, jobId);
    const [competency] = rubric?.competencies ?? [];
    await evidence.saveRequestQuestions(ctx, draft.id, [
      question({}),
      question({ type: 'yes_no', label: 'Can you start in January?', required: false }),
      question({
        type: 'work_sample',
        label: TASK,
        competencyId: competency?.id ?? '',
        task: 'Write the first ten cases and how you would score them.',
        minutes: '30',
        aiPolicy: 'allowed_with_disclosure',
        required: true,
      }),
    ]);
    const { portalToken } = await evidence.sendRequest(
      ctx,
      draft.id,
      { message: 'Hi, a few questions please.', reason: 'Synthetic: questions', followUp: false },
      async () => ({ messageId: crypto.randomUUID() }),
    );
    return { requestId: draft.id, token: portalToken };
  });

test('Scenario: The candidate answers the questions without an account, by keyboard; a required one is asked for first', async ({
  page,
}) => {
  const { requestId, token } = await sendWithQuestions();
  await page.goto(portalPath(token));
  const dialects = page.getByRole('region', { name: new RegExp(DIALECTS.replace('?', '\\?')) });
  await expect(dialects.getByText('Required')).toBeVisible();
  const work = page.getByRole('region', { name: new RegExp(TASK) });
  await expect(work.getByText('Suggested time: 30 minutes')).toBeVisible();
  await expect(work.getByText('AI use: allowed. Tell us what you used it for.')).toBeVisible();
  // 44 px fields on the upload page.
  const answer = dialects.getByRole('textbox', { name: 'Your answer' });
  expect((await answer.boundingBox())?.height).toBeGreaterThanOrEqual(44);

  // Every competency item goes to the interview, so only the questions are left.
  for (const box of await page.getByRole('checkbox', { name: /rather walk through it in the interview/ }).all())
    await box.check();
  const send = page.getByRole('button', { name: 'Send to the hiring team' });
  await send.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Answer every question marked Required, then send.')).toBeVisible();
  // AIV-P2-165 (WCAG 2.2 3.3.1): focus moves to the first required answer, and each missing one is marked at its field.
  await expect(answer).toBeFocused();
  await expect(answer).toHaveAttribute('aria-invalid', 'true');
  await expect(answer).toHaveAccessibleDescription('This question is required. Answer it to send.');
  const workAnswer = work.getByRole('textbox', { name: /Your answer/ });
  await expect(workAnswer).toHaveAttribute('aria-invalid', 'true');
  await expect(
    work.getByText('This task is required. Write an answer, add a file, or tick “I cannot do this”.'),
  ).toBeVisible();
  // The optional yes or no is never marked.
  await expect(page.getByRole('radiogroup')).not.toHaveAttribute('aria-invalid');
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await expectAccessible(page);
  }
  await page.emulateMedia({ colorScheme: 'light' });

  await answer.focus();
  await page.keyboard.type('Gulf and Levantine');
  await expect(answer).not.toHaveAttribute('aria-invalid');
  await page.getByRole('radio', { name: 'Yes' }).focus();
  await page.keyboard.press('Space');
  // "I cannot do this" costs nothing.
  await work.getByRole('checkbox', { name: 'I cannot do this' }).focus();
  await page.keyboard.press('Space');
  await expect(work.getByText(/Choosing this costs you nothing/)).toBeVisible();

  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await expectAccessible(page);
  }
  await send.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Your evidence has gone to the hiring team' })).toBeVisible();
  expect(await statusOf(requestId)).toBe('answered');
  const saved = await asAp((ctx) =>
    ctx.tx.execute<{ text: string | null; declined: boolean }>(
      sql`select text, declined from evidence.request_question_answer where request_id = ${requestId}
        order by declined, text nulls last`,
    ),
  );
  expect(saved.map((r) => [r.text, r.declined])).toEqual([
    ['Gulf and Levantine', false],
    [null, false],
    [null, true],
  ]);
});
