import { expect, test, type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { completeCandidateSignUp, newAddress, signIn } from './auth.ts';
import { asAp } from './portalRequest.ts';

// AIV-P3-015: journey J5, one new synthetic candidate from the home page to a withdrawn application, over the jobs
// seed.ts publishes for "Candidate site employers". Each step's refusals, wording and isolation are proven by its own
// spec or a lower layer. shortcut: no free CV check step, it is not built (AIV-P3-010, AIV-P3-011); add it with them.

const EMPLOYER = 'employer@example.com';
const JOB = 'Senior AI Engineer';
const OTHER_JOB = 'Senior Software Engineer, Banking';
const PAY_RULE = 'Paying never changes how recruiters rank you.';
// seed.ts's client behind the banking job: only its descriptor may be public.
const CLIENT = 'Dune Logistics';

// Its own client address: the apply form allows 10 sends a minute from one.
test.use({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.15' } });

/** A job's own words carry no weight or score; the home page's copy may say "score". */
const noScoring = (page: Page) => expect(page.getByRole('main')).not.toContainText(/weight|score/i);

/** A public page: the step checks, and its response never names the client. */
async function checkPublic(page: Page) {
  await expectAccessibleInBothThemes(page);
  expect(await (await page.request.get(page.url())).text()).not.toContain(CLIENT);
}

async function send(page: Page, title: string) {
  await expect(page.getByRole('heading', { level: 1, name: `Apply for ${title}` })).toBeVisible();
  await expectAccessibleInBothThemes(page);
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
    await page.goto('/jobs');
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
        .getByRole('region', { name: 'New applications, strongest first pass first' })
        .getByRole('listitem')
        .filter({ has: recruiter.getByText(name, { exact: true }) }),
    ).toContainText('Careers page');
    await recruiter.context().close();
  });

  await test.step("the recruiter's evidence request appears in My applications and is answered", async () => {
    // The recruiter's send, through the module (the send screen is evidence-request-send.spec.ts).
    await asAp(async (ctx, evidence) => {
      // A new applicant has no assessment yet, so there is no claim to ask about: ask for one competency of the rubric.
      const [ids] = await ctx.tx.execute<{ candidateId: string; jobId: string; competencyId: string }>(sql`
        select (select id from candidates.person where display_name = ${name}) as "candidateId",
               v.job_id as "jobId", c.id as "competencyId"
          from jobs.job j
          join jobs.rubric_version v on v.job_id = j.id and v.status = 'approved'
          join jobs.competency c on c.rubric_version_id = v.id and c.name = 'Retrieval'
         where j.title = ${JOB} and j.workspace_id = ${ctx.workspaceId}`);
      const draft = await evidence.createDraftRequest(ctx, {
        candidateId: ids?.candidateId ?? '',
        jobId: ids?.jobId ?? '',
        competencyId: ids?.competencyId ?? '',
      });
      await evidence.sendRequest(
        ctx,
        draft.id,
        { message: 'Hi, a link please.', reason: 'Synthetic: missing evidence', followUp: false },
        async () => ({ messageId: crypto.randomUUID() }),
      );
    }, EMPLOYER);

    await page.goto('/candidates/me');
    await expectAccessibleInBothThemes(page);
    await page.getByRole('link', { name: `Add evidence: ${JOB}` }).click();
    await expect(page.getByRole('heading', { level: 1, name: /show us/ })).toBeVisible();
    await expectAccessibleInBothThemes(page);
    for (const box of await page.getByRole('checkbox', { name: /^I cannot share this/ }).all()) await box.check();
    await page.getByRole('button', { name: 'Send to the hiring team' }).click();
    await expect(page.getByText(`Your evidence has gone to the hiring team for ${JOB}.`)).toBeVisible();
  });

  await test.step('a second application is withdrawn', async () => {
    await page.goto('/jobs');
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
    await expectAccessibleInBothThemes(page);
  });
});
