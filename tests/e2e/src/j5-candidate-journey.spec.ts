import { expect, test, type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { completeCandidateSignUp, newAddress, signIn } from './auth.ts';
import { expectAccessible } from './gallery.ts';
import { asAp } from './portalRequest.ts';
import { choose } from './choose.ts';

// AIV-P3-015: journey J5, one new synthetic candidate from the home page to a withdrawn application, over the jobs
// seed.ts publishes for "Candidate site employers". Each step's refusals, wording and isolation are proven by its own
// spec or a lower layer.

const EMPLOYER = 'employer@example.com';
const JOB = 'Senior AI Engineer';
const OTHER_JOB = 'Senior Software Engineer, Banking';
const PAY_RULE = 'Paying never changes how recruiters rank you.';
// seed.ts's client behind the banking job: only its descriptor may be public.
const CLIENT = 'Dune Logistics';
// Her two answers to the evidence request.
const WORK_LINK = 'https://work.credalent.example/huda/search';
const NOTE = 'I built the search index and measured it on 200 labelled questions.';

// Its own client address: the apply form allows 10 sends a minute from one.
test.use({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.15' } });

/** A job's own words carry no weight or score; the home page's copy may say "score". */
const noScoring = (page: Page) => expect(page.getByRole('main')).not.toContainText(/weight|score/i);

/** A public page's response never names the client. */
async function checkPublic(page: Page) {
  expect(await (await page.request.get(page.url())).text()).not.toContain(CLIENT);
}

const column = (x: number, lines: string[]) =>
  lines.map((line, i) => `BT /F1 10 Tf ${x} ${780 - i * 16} Td (${line}) Tj ET`);

/**
 * A one-page synthetic PDF CV of Sara Al Qahtani: contact and skills in a sidebar, the work beside it. Helvetica lines
 * at points from the page's bottom left.
 */
function twoColumnCv(): Buffer {
  const content = [
    ...column(40, ['Sara Al Qahtani', 'sara@example.com', '+44 7700 900123', 'Skills', 'Python', 'Retrieval']),
    ...column(250, [
      'Experience',
      'Senior AI Engineer, Example Retail',
      '2023 - Present',
      'Built an evaluation set of common refund questions',
      'AI Engineer, Northwind',
      '2020 - 2023',
      'Led the move of the search service to a new index',
      'Education',
      'BSc Computer Science, 2016 - 2020',
    ]),
  ].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [4 0 R] /Count 1 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 5 0 R /Resources << /Font << /F1 3 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = out.length;
    out += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out);
}

async function send(page: Page, title: string) {
  await expect(page.getByRole('heading', { level: 1, name: `Apply for ${title}` })).toBeVisible();
  await page.getByRole('checkbox', { name: /^I agree that the hiring team/ }).check();
  await page.getByRole('button', { name: 'Send application' }).click();
  await expect(page.getByText(`Application sent for ${title}.`)).toBeVisible();
}

test('J5: find a job, apply with a free account, answer an evidence request, withdraw', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const email = newAddress('huda.almansoori');
  const name = `Huda Al Mansoori ${email.replace(/\D/g, '')}`;

  await test.step('home: search "AI"', async () => {
    await page.goto('/candidates');
    await expect(page.getByRole('region', { name: 'New this week' }).getByRole('heading', { level: 3 })).toHaveCount(3);
    // Said on the home page and at sign-up; the shared public footer does not carry it (AIV-P1-334).
    await expect(page.getByRole('main')).toContainText(PAY_RULE);
    await checkPublic(page);
    await page.getByRole('searchbox', { name: 'Search jobs' }).fill('AI');
    await page.getByRole('button', { name: 'Find jobs' }).click();
    await expect(page).toHaveURL(/\/jobs\?q=AI$/);
    await checkPublic(page);
    await noScoring(page);
  });

  await test.step('job: its competencies, and no private field in the public answers', async () => {
    await page.getByRole('link', { name: JOB, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: JOB })).toBeVisible();
    for (const competency of ['Retrieval', 'Python', 'Product judgement', 'Testing and quality'])
      await expect(page.getByRole('main')).toContainText(competency);
    await checkPublic(page);
    await noScoring(page);
    const slug = new URL(page.url()).pathname.split('/').pop();
    const answer = await page.request.get(`/api/public/jobs/${slug}`);
    expect(answer.status()).toBe(200);
    expect(await answer.text()).not.toMatch(new RegExp(`weight|score|client|${CLIENT}`, 'i'));
  });

  await test.step("the client's own job names only its descriptor, on its page and in its public answer", async () => {
    const jobPage = page.url();
    await page.goto(`/jobs?q=${encodeURIComponent(OTHER_JOB)}`);
    await page.getByRole('link', { name: OTHER_JOB, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: OTHER_JOB })).toBeVisible();
    await checkPublic(page);
    await noScoring(page);
    const slug = new URL(page.url()).pathname.split('/').pop();
    expect(await (await page.request.get(`/api/public/jobs/${slug}`)).text()).not.toContain(CLIENT);
    await page.goto(jobPage);
  });

  await test.step('apply: create the free account, consent, send', async () => {
    await page.getByRole('link', { name: 'Apply' }).click();
    await page.getByRole('main').getByRole('link', { name: 'Create free account' }).click();
    await expect(page.getByRole('main')).toContainText(PAY_RULE);
    await completeCandidateSignUp(page, name, email);
    await send(page, JOB);
  });

  await test.step('the recruiter Inbox shows it from the careers page', async () => {
    const recruiter = await (await browser.newContext()).newPage();
    await signIn(recruiter, { email: EMPLOYER });
    await recruiter.goto('/app/inbox');
    await recruiter.getByRole('button', { name: `Show details for ${name}` }).click();
    await expect(
      recruiter
        .getByRole('region', { name: 'New applications: not assessed yet first, then the strongest first pass' })
        .getByRole('listitem')
        .filter({ has: recruiter.getByText(name, { exact: true }) }),
    ).toContainText('Careers page');
    await recruiter.context().close();
  });

  await test.step("the recruiter's evidence request appears in My applications and is answered", async () => {
    // The recruiter's send, through the module (the send screen is evidence-request-send.spec.ts).
    await asAp(async (ctx, evidence) => {
      // A new applicant has no assessment yet, so there is no claim to ask about: the draft asks for each of the rubric's four competencies.
      const [ids] = await ctx.tx.execute<{ candidateId: string; jobId: string }>(sql`
        select (select id from candidates.person where display_name = ${name}) as "candidateId",
               j.id as "jobId"
          from jobs.job j
         where j.title = ${JOB} and j.workspace_id = ${ctx.workspaceId}`);
      // The recruiter's "Assess fully" first (AIV-P2-160): a careers application is held until then.
      await ctx.tx.execute(sql`update intake.application set held = false where person_id = ${ids?.candidateId ?? ''}`);
      const draft = await evidence.createDraftRequest(ctx, {
        candidateId: ids?.candidateId ?? '',
        jobId: ids?.jobId ?? '',
      });
      await evidence.sendRequest(
        ctx,
        draft.id,
        { message: 'Hi, a link please.', reason: 'Synthetic: missing evidence', followUp: false },
        async () => ({ messageId: crypto.randomUUID() }),
      );
    }, EMPLOYER);

    // AIV-P2-193: the request is on the notifications list, under "Needs you", with its one button.
    await page.goto('/candidates/me');
    await page.getByRole('banner').getByRole('link', { name: 'Notifications, 1 new' }).click();
    const needsYou = page.getByRole('region', { name: 'Needs you' });
    await expect(needsYou.getByRole('listitem')).toContainText('asks for 4 things');
    await expectAccessible(page);
    // AIV-P2-194: a question, sent once and stored under the account.
    await page.getByRole('button', { name: 'Ask a question' }).click();
    await page.getByLabel('Your question').fill(`Synthetic: can I send a link? ${name}`);
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(page.getByText('Sent. The answer will show here.')).toBeVisible();
    await needsYou.getByRole('link', { name: /^Share it/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: /show us/ })).toBeVisible();
    // AIV-P1-783: the recruiter's message is on the page; she answers two and declines the rest in one press.
    await expect(page.getByRole('region', { name: 'Message from the hiring team' })).toContainText(
      'Hi, a link please.',
    );
    await page.getByRole('region', { name: /^1\. / }).getByLabel('Link to the work').fill(WORK_LINK);
    await page
      .getByRole('region', { name: /^2\. / })
      .getByRole('textbox', { name: /^A short note/ })
      .fill(NOTE);
    await page.getByRole('button', { name: 'I have nothing to add for the other 2' }).click();
    await expect(page.getByRole('checkbox', { name: /^I cannot share this/, checked: true })).toHaveCount(2);
    await page.getByRole('button', { name: 'Send to the hiring team' }).click();
    await expect(page.getByText(`Your evidence has gone to the hiring team for ${JOB}.`)).toBeVisible();
  });

  await test.step('a second application is withdrawn', async () => {
    await page.goto(`/jobs?q=${encodeURIComponent(OTHER_JOB)}`);
    await page.getByRole('link', { name: OTHER_JOB, exact: true }).click();
    await page.getByRole('link', { name: 'Apply' }).click();
    await send(page, OTHER_JOB);
    await page.getByRole('link', { name: 'Go to My applications' }).click();
    await page.getByRole('button', { name: `Withdraw application: ${OTHER_JOB}` }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Withdraw', exact: true }).click();
    await expect(dialog).toBeHidden();
    const rows = page.getByRole('main').getByRole('listitem');
    await expect(rows.filter({ hasText: OTHER_JOB })).toContainText('Withdrawn');
    await expect(rows.filter({ hasText: JOB })).toContainText('Evidence sent');
    // The journey's one axe check, at its main state; the dark theme is dark-sweep.spec.ts.
    await expectAccessible(page);
    // Stored: the request is answered, and the second application is kept as withdrawn.
    const left = await asAp(
      async (ctx) => ({
        requests: (
          await ctx.tx.execute<{ status: string }>(sql`select r.status from evidence.request r
            join candidates.person p on p.id = r.candidate_id where p.display_name = ${name}`)
        ).map((row) => row.status),
        stages: (
          await ctx.tx.execute<{ title: string; stage: string }>(sql`select j.title, a.stage
            from intake.application a join jobs.job j on j.id = a.job_id
            join candidates.person p on p.id = a.person_id where p.display_name = ${name}`)
        ).map((row) => `${row.title}: ${row.stage}`),
        // AIV-P1-783: her two answers, and the other two as not shared.
        answers: [
          ...(await ctx.tx.execute<{ link: string | null; note: string | null; interview: boolean }>(sql`
            select a.link, a.note, a.interview from evidence.request_answer a
            join evidence.request r on r.id = a.request_id
            join candidates.person p on p.id = r.candidate_id where p.display_name = ${name}
            order by a.interview, a.link nulls last`)),
        ],
        // AIV-P2-194: her question is in the console's one list, under an account and no workspace.
        questions: [
          ...(await ctx.tx.execute(sql`select 1 from support.request_index
            where candidate_account_id is not null and workspace_id is null`)),
        ].length,
      }),
      EMPLOYER,
    );
    expect(left.requests).toEqual(['answered']);
    expect(left.answers).toEqual([
      { link: WORK_LINK, note: null, interview: false },
      { link: null, note: NOTE, interview: false },
      { link: null, note: null, interview: true },
      { link: null, note: null, interview: true },
    ]);
    expect(left.questions).toBeGreaterThan(0);
    expect(left.stages).toContain(`${OTHER_JOB}: withdrawn`);
  });

  await test.step('free CV check: a two-column CV passes three of four, and reads against one job', async () => {
    await page.goto('/candidates');
    await page.getByRole('link', { name: 'Free CV check' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Free CV check' })).toBeVisible();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Upload CV' }).click();
    await (await chooser).setFiles({ name: 'sara-cv.pdf', mimeType: 'application/pdf', buffer: twoColumnCv() });
    await choose(page.getByRole('combobox', { name: 'Check against' }), { label: JOB });
    await page.getByRole('button', { name: 'Run the check' }).press('Enter');
    const result = page.getByRole('region', { name: 'Can software read it?' });
    await expect(result).toContainText('3 of 4 checks passed.');
    await expect(result).toContainText('The two-column layout may be read out of order. A single column is safer.');
    await result.getByRole('button', { name: 'Show all checks' }).press('Enter');
    await expect(result.getByRole('listitem').filter({ hasText: 'Two columns' })).toContainText(
      'FailTwo columnsOn page 1. Use a single column so software reads each section in order.',
    );
    const match = page.getByRole('region', { name: `Your CV and ${JOB}` });
    await expect(match).toContainText(/Match aid: \d+ of 100\s*Observed/);
    await expect(match).toContainText('A reading aid, not an assessment. Recruiters never see it.');
    await expect(match).toContainText('Words the job uses that your CV does not');
    await expect(match).toContainText('Add one only if it is true for you.');
    await expect(match).toContainText('No outcome: add a number if you have one');
    await expect(match).toContainText('Built an evaluation set of common refund questions');
    // Nothing of the CV or the result is in the address: the public job's slug alone may be.
    expect(page.url()).toMatch(/\/candidates\/cv-check$/);
  });
});
