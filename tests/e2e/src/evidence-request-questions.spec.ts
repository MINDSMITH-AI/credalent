import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { hydrated, expectAccessible } from './gallery.ts';
import { signIn } from './auth.ts';
import { choose } from './choose.ts';
import { expect, test } from './csp.ts';
import { AP, asAp } from './portalRequest.ts';

// AIV-P2-163 layer (b), a step of J2: on Sara Al Qahtani's evidence request preview (AP's workspace "Demo", seed.ts) the
// recruiter rewords the ask and adds her own questions and a work sample, by keyboard. Every change is saved on the
// draft and nothing is sent. Sara's draft is shared with evidence-request-preview.spec.ts, so this spec puts it back.
const preview = (page: Page) => page.getByRole('dialog', { name: 'Preview: evidence request to Sara Al Qahtani' });

async function openPreview(page: Page) {
  await page.goto('/app/jobs');
  await page.getByRole('link', { name: 'Senior AI Engineer' }).click();
  const profile = page
    .getByRole('table', { name: 'Ranked candidates' })
    .getByRole('link', { name: 'Sara Al Qahtani', exact: true });
  await hydrated(profile);
  await profile.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sara Al Qahtani' })).toBeVisible();
  const request = page.getByRole('button', { name: 'Request evidence', exact: true });
  await hydrated(request);
  await request.focus();
  await page.keyboard.press('Enter');
  const card = preview(page);
  await expect(card).toBeVisible();
  return card;
}

/** Sara's open draft for Senior AI Engineer, as the module reads it: its id, its questions and the audit of edits. */
const saraDraft = () =>
  asAp(async (ctx, evidence) => {
    const [row] = await ctx.tx.execute<{ id: string }>(sql`
      select r.id from evidence.request r
      join candidates.person p on p.id = r.candidate_id and p.display_name = 'Sara Al Qahtani'
      join jobs.job j on j.id = r.job_id and j.title = 'Senior AI Engineer'
      where r.status = 'draft'`);
    const id = row?.id ?? '';
    const edits = await ctx.tx.execute<{ after: unknown }>(
      sql`select after from audit.entry where subject_id = ${id} and action = 'evidence_request.edited'`,
    );
    return { id, questions: await evidence.listRequestQuestions(ctx, id), edits: edits.map((e) => e.after) };
  });

test.afterEach(async () => {
  // Back as the other specs expect it: no questions, the ask in the rubric's words.
  await asAp(async (ctx, evidence) => {
    const { id } = (await saraDraft()) ?? { id: '' };
    if (!id) return;
    await evidence.saveRequestQuestions(ctx, id, []);
    await ctx.tx.execute(sql`update evidence.request_item set wording = null where request_id = ${id}`);
  });
});

test('Scenario: The recruiter builds the form and nothing is sent until she confirms (keyboard, axe, light and dark)', async ({
  page,
}) => {
  await signIn(page, { email: AP });
  const card = await openPreview(page);

  // Reword the ask Sara will see.
  await card.getByRole('button', { name: 'Edit the wording of item 1' }).focus();
  await page.keyboard.press('Enter');
  const wording = card.getByRole('textbox', { name: 'Wording the candidate sees for item 1' });
  await wording.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('A sample of the Gulf Arabic evaluation set, or how you built it.');
  await card.getByRole('button', { name: 'Save wording' }).focus();
  await page.keyboard.press('Enter');
  await expect(card.getByText('Reworded by you')).toBeVisible();

  // A required short question.
  await card.getByRole('button', { name: 'Add a question' }).focus();
  await page.keyboard.press('Enter');
  await card
    .getByRole('textbox', { name: 'Question', exact: true })
    .fill('Which Gulf Arabic dialects have you evaluated?');
  await card.getByRole('checkbox', { name: 'Required' }).focus();
  await page.keyboard.press('Space');
  await card.getByRole('button', { name: 'Save question' }).focus();
  await page.keyboard.press('Enter');
  await expect(card.getByText('1. Which Gulf Arabic dialects have you evaluated?')).toBeVisible();

  // A work sample for one competency of the approved scoring guide, 30 minutes.
  await card.getByRole('button', { name: 'Add a question' }).click();
  await choose(card.getByRole('combobox', { name: 'Type' }), 'work_sample');
  await expect(
    card.getByText(
      'Keep it short and about this job. Never ask for unpaid production work or another employer’s code.',
    ),
  ).toBeVisible();
  await choose(card.getByRole('combobox', { name: 'Competency' }), { index: 1 });
  await card.getByRole('textbox', { name: 'Title' }).fill('Design an eval for a merchant assistant');
  await card.getByRole('textbox', { name: 'Task' }).fill('Write the first ten cases and how you would score them.');
  await expect(card.getByRole('radio', { name: '30 minutes' })).toBeChecked();
  await card.getByRole('button', { name: 'Save question' }).click();
  await expect(card.getByText('2. Design an eval for a merchant assistant')).toBeVisible();
  await expect(card.getByText(/Suggested time: 30 minutes/)).toBeVisible();
  await expect(card.getByText(/Nothing changes until you confirm/)).toBeVisible();

  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await expectAccessible(page);
  }
  await card.getByRole('button', { name: 'Cancel' }).click();

  // Still a draft, the questions saved on it, and the audit names ids only.
  const draft = await saraDraft();
  expect(draft.questions.map((q) => [q.type, q.required, q.minutes])).toEqual([
    ['short_text', true, null],
    ['work_sample', false, 30],
  ]);
  expect(JSON.stringify(draft.edits)).not.toMatch(/Gulf|merchant|sample of/);
  expect(draft.edits).toContainEqual(expect.objectContaining({ questions: 2 }));
});
