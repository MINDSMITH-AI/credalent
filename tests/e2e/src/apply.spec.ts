import { expect, test, type Page } from '@playwright/test';
import { completeCandidateSignUp, newAddress, signIn } from './auth.ts';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { expectAccessible } from './gallery.ts';
import { choose } from './choose.ts';
import { sql } from 'drizzle-orm';
import { asAp } from './portalRequest.ts';

// AIV-P3-008, journey J5 step 6: the apply form at /jobs/[slug]/apply, for the five synthetic jobs published
// by seed.ts ("Candidate site employers"). A CV uploads to this harness's Azurite and settles clean at once (AIV-P1-214);
// the application, consent, link and outbox event in one transaction are proven against Azurite and PostgreSQL in
// tests/integration/src/apply.test.ts, and the scan message in ApplyForm.test.tsx. This spec
// covers the page, the way in from a job through sign-up (AIV-P3-016), the application in the recruiter's Inbox, the
// keyboard path and axe. A guest calling the actions is tests/integration/src/apply.test.ts. Synthetic people only; each
// candidate uses a new address, so a retry or a reused database never starts from "already applied".

const EMPLOYER = 'employer@example.com';

// The apply limiter allows 10 sends and uploads a minute per caller address (candidate-apply/services/limit.ts), and
// here every request comes from one, so a fast run spends the minute and the next send answers "Too many tries". Each
// test is its own caller. Same-origin requests only: a custom header on the browser's upload to Azurite would need a
// CORS preflight.
test.beforeEach(async ({ page, baseURL }) => {
  const caller = `10.57.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  await page.route(`${baseURL}/**`, (route) =>
    route.continue({ headers: { ...route.request().headers(), 'x-forwarded-for': caller } }),
  );
});

const formHeading = (page: Page, title: string) => page.getByRole('heading', { level: 1, name: `Apply for ${title}` });

/** The job from the list, and Apply on it: the form when signed in, candidate sign-in when not. */
const chooseApply = async (page: Page, title: string) => {
  await page.goto(`/jobs?q=${encodeURIComponent(title)}`);
  await page.getByRole('link', { name: title, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await page.getByRole('link', { name: 'Apply' }).click();
};

/** The form for `title`, reached as a new candidate reaches it: Apply, Create free account, back to the same job. */
const openApply = async (page: Page, title: string, fullName = 'Omar Rahman', email = newAddress('apply')) => {
  await chooseApply(page, title);
  await page.getByRole('main').getByRole('link', { name: 'Create free account' }).click();
  await completeCandidateSignUp(page, fullName, email);
  await expect(page).toHaveURL(/\/jobs\/[a-z0-9-]+\/apply$/);
  await expect(formHeading(page, title)).toBeVisible();
};
const consent = (page: Page) =>
  page.getByRole('checkbox', {
    name: 'I agree that the hiring team for this job may review what I share. I can ask for it to be deleted.',
  });
const send = (page: Page) => page.getByRole('button', { name: 'Send application' });

test('Scenario: Apply, create an account, come back to the same job and send by keyboard; it reaches the recruiter Inbox', async ({
  page,
  browser,
}) => {
  const email = newAddress('priya.nair');
  const name = `Priya Nair ${email.replace(/\D/g, '')}`;
  await openApply(page, 'Senior AI Engineer', name, email);
  await expect(page.getByLabel('Full name')).toHaveValue(name);
  await expect(page.getByLabel('Email')).toHaveValue(email);
  // The verified email is read-only: the account links to the record that email finds, so it cannot be another's.
  await expect(page.getByLabel('Email')).toHaveAttribute('readonly', '');
  // The keyboard path: every field in order, the box ticked with Space, the application sent with Enter.
  await page.getByLabel('Full name').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Email')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.type('Dubai, UAE');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Choose a file' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.type('https://github.com/example/llm-eval-harness');
  await page.keyboard.press('Tab');
  await page.keyboard.type('https://work.credalent.example/evals');
  // "Practical details (optional)" (AIV-P2-163): every field in reading order, each may be passed over.
  const details = page.getByRole('region', { name: /4\. Practical details/ });
  const salary = details.getByRole('group', { name: 'Salary expectation, a month' });
  for (const field of [
    salary.getByLabel('From', { exact: true }),
    salary.getByLabel('To', { exact: true }),
    salary.getByLabel('Currency', { exact: true }),
    details.getByLabel('Negotiable', { exact: true }),
    details.getByLabel('Notice period, in days'),
    details.getByLabel('Right to work where the job is'),
    details.getByLabel('Where you would work from'),
    details.getByLabel('Can you work from the job’s location?'),
    ...['Day', 'Evening', 'Night', 'Weekend'].map((shift) =>
      details.getByRole('checkbox', { name: shift, exact: true }),
    ),
  ]) {
    await page.keyboard.press('Tab');
    await expect(field).toBeFocused();
  }
  await page.keyboard.press('Tab');
  await expect(consent(page)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(consent(page)).toBeChecked();
  // The privacy notice link sits in the consent line, between the box and Send (AIV-P1-492).
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Read the privacy notice (opens in a new tab)' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(send(page)).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page.getByText('Application sent for Senior AI Engineer.')).toBeVisible();
  await expect(
    page.getByText(
      'A recruiter will review your work against the four competencies. You can follow each stage, and answer any evidence request, from My applications.',
    ),
  ).toBeVisible();
  await expect(page.getByText(/no links to your work/)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Go to My applications' })).toHaveAttribute('href', '/candidates/me');

  // The recruiter's Inbox shows it, with its source.
  const recruiter = await (await browser.newContext()).newPage();
  await signIn(recruiter, { email: EMPLOYER });
  await recruiter.goto('/app/inbox');
  const row = recruiter
    .getByRole('region', { name: 'New applications: not assessed yet first, then the strongest first pass' })
    .getByRole('listitem')
    .filter({ has: recruiter.getByText(name, { exact: true }) });
  await recruiter.getByRole('button', { name: `Show details for ${name}` }).click();
  await expect(row).toContainText('Careers page');
  await recruiter.context().close();

  await page.getByRole('link', { name: 'Go to My applications' }).click();
  await expect(page.getByRole('main').getByRole('listitem')).toContainText(['Senior AI Engineer']);

  // Scenario: Applying twice to the same job: the candidate is told, and no second application is created.
  await chooseApply(page, 'Senior AI Engineer');
  await consent(page).check();
  await send(page).click();
  await expect(
    page.getByRole('alert').filter({
      hasText: 'You have already applied. Add work to your application from My applications.',
    }),
  ).toBeVisible();
  await expect(page.getByLabel('Full name')).toHaveValue(name);
});

test('AIV-P2-163 Scenario: Practical details on the apply page: optional, saying why, stored as the candidate’s own', async ({
  page,
}) => {
  const email = newAddress('maria.santos');
  const name = `Maria Santos ${email.replace(/\D/g, '')}`;
  await openApply(page, 'Senior AI Engineer', name, email);
  const details = page.getByRole('region', { name: /4\. Practical details/ });
  await expect(details.getByText(/never change how your work is scored/)).toBeVisible();
  await expect(details.getByText('So the team can plan a start date. 0 means you can start now.')).toBeVisible();
  // The candidate site's 44 px fields.
  const notice = details.getByLabel('Notice period, in days');
  expect((await notice.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await notice.focus();
  await page.keyboard.type('60');
  await choose(details.getByRole('combobox', { name: 'Right to work where the job is' }), 'needs_sponsorship');
  await expectAccessibleInBothThemes(page);
  await consent(page).check();
  await send(page).click();
  await expect(page.getByText('Application sent for Senior AI Engineer.')).toBeVisible();
  // Stored with the application as hers; what she left empty is not given. Nothing of it is in the address.
  expect(page.url()).not.toMatch(/60|sponsorship/);
  const stored = await asAp(async (ctx) => {
    const [row] = await ctx.tx.execute<{
      notice_days: number;
      right_to_work: string;
      salary_currency: string | null;
      sources: Record<string, { source: string }>;
    }>(sql`
      select f.notice_days, f.right_to_work, f.salary_currency, f.sources from intake.practical_facts f
      join intake.application a on a.id = f.application_id
      join candidates.person p on p.id = a.person_id and p.display_name = ${name}`);
    return row;
  }, EMPLOYER);
  expect(stored).toMatchObject({ notice_days: 60, right_to_work: 'needs_sponsorship', salary_currency: null });
  expect(Object.fromEntries(Object.entries(stored?.sources ?? {}).map(([k, v]) => [k, v.source]))).toEqual({
    noticeDays: 'candidate',
    rightToWork: 'candidate',
  });
});

test('AIV-P3-018 Scenario: A LinkedIn-tagged link keeps its source through sign-up, and the recruiter Inbox says LinkedIn', async ({
  page,
  browser,
}) => {
  const email = newAddress('amal.nasser');
  const name = `Amal Nasser ${email.replace(/\D/g, '')}`;
  await page.goto('/jobs?q=Senior+AI+Engineer');
  await page.getByRole('link', { name: 'Senior AI Engineer', exact: true }).click();
  const href = await page.getByRole('link', { name: 'Apply' }).getAttribute('href');
  // The tag rides in the page's own address through sign-up, so it belongs to this job's form only.
  await page.goto(`${href}?source=linkedin`);
  await page.getByRole('main').getByRole('link', { name: 'Create free account' }).click();
  await completeCandidateSignUp(page, name, email);
  await expect(page).toHaveURL(/\/jobs\/[a-z0-9-]+\/apply\?source=linkedin$/);
  await expect(formHeading(page, 'Senior AI Engineer')).toBeVisible();
  await consent(page).check();
  await send(page).click();
  await expect(page.getByText('Application sent for Senior AI Engineer.')).toBeVisible();

  const recruiter = await (await browser.newContext()).newPage();
  await signIn(recruiter, { email: EMPLOYER });
  await recruiter.goto('/app/inbox');
  const row = recruiter
    .getByRole('region', { name: 'New applications: not assessed yet first, then the strongest first pass' })
    .getByRole('listitem')
    .filter({ has: recruiter.getByText(name, { exact: true }) });
  await recruiter.getByRole('button', { name: `Show details for ${name}` }).click();
  await expect(row).toContainText('LinkedIn');
  // The source filter lists LinkedIn once two sources are in the Inbox.
  await choose(recruiter.getByLabel('Source'), { label: 'LinkedIn' });
  await expect(row).toBeVisible();
  // Keyboard: the filter is a labelled select, reached and changed from the keyboard.
  await recruiter.getByLabel('Source').focus();
  await expect(recruiter.getByLabel('Source')).toBeFocused();
  await expectAccessibleInBothThemes(recruiter);
  await recruiter.context().close();
});

test('Scenario: A failed sign-in keeps the job chosen, and signing in returns to its form', async ({ page }) => {
  await chooseApply(page, 'QA Automation Engineer');
  await expect(page).toHaveURL(/\/candidates\/sign-in\?next=%2Fjobs%2Fqa-automation-engineer-[0-9a-f]+%2Fapply$/);
  const email = newAddress('huda');
  await signIn(page, { email, verified: false });
  await expect(page.getByRole('alert').filter({ hasText: 'Verify your email to continue.' })).toBeVisible();
  // Both ways on still carry the job, and so does going back and forth between them.
  const create = page.getByRole('main').getByRole('link', { name: 'Create free account' });
  await expect(create).toHaveAttribute('href', /\?next=%2Fjobs%2Fqa-automation-engineer-[0-9a-f]+%2Fapply$/);
  await create.click();
  await page.getByRole('main').getByRole('link', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/candidates\/sign-in\?next=%2Fjobs%2Fqa-automation-engineer-[0-9a-f]+%2Fapply$/);
  await signIn(page, { email });
  // Signed in with no full name or kind of work yet: sign-up first, then the same form.
  await expect(page).toHaveURL(/\/candidates\/signup\?next=%2Fjobs%2Fqa-automation-engineer-[0-9a-f]+%2Fapply$/);
  await page.getByLabel('Full name').fill('Huda Al Mansoori');
  await choose(page.getByLabel('What kind of work do you do?'), { label: 'QA and test automation' });
  await page.getByRole('button', { name: 'Create free account' }).click();
  await expect(formHeading(page, 'QA Automation Engineer')).toBeVisible();
});

test('a session that ends while the form is open: the form stays, and signing in from it in a new tab lets it be sent', async ({
  page,
  context,
}) => {
  const email = newAddress('session.end');
  await openApply(page, 'Senior AI Engineer', 'Omar Rahman', email);
  const location = page.getByLabel('Where you are based');
  const work = page.getByLabel(/^Retrieval/);
  await location.fill('Dubai, UAE');
  await work.fill('https://github.com/example/llm-eval-harness');
  await consent(page).check();
  const formKept = async () => {
    await expect(location).toHaveValue('Dubai, UAE');
    await expect(work).toHaveValue('https://github.com/example/llm-eval-harness');
    await expect(consent(page)).toBeChecked();
  };
  const signedOut = page.getByRole('alert').filter({ hasText: 'You are signed out.' });
  await context.clearCookies({ name: '__Host-credalent-candidate' });

  // The upload says so too, and not "Try again", which could not work.
  const upload = page.getByRole('button', { name: 'Choose a file' });
  const chooseCv = async () => {
    const chooser = page.waitForEvent('filechooser');
    await upload.click();
    await (await chooser).setFiles({ name: 'cv.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') });
  };
  const chooseAgain = /Your CV was not uploaded\. Choose it again after you sign in\.$/;
  await chooseCv();
  await expect(signedOut).toBeVisible();
  await expect(upload).toHaveAccessibleDescription(chooseAgain);
  await formKept();

  await send(page).click();
  await expect(signedOut).toBeVisible();
  await expect(page.getByText('Application sent for')).toHaveCount(0);
  await formKept();
  await expectAccessible(page);

  const opened = context.waitForEvent('page');
  await signedOut.getByRole('link', { name: 'Sign in (opens in a new tab)' }).click();
  const tab = await opened;
  await expect(tab).toHaveURL(/\/candidates\/sign-in\?next=%2Fjobs%2Fsenior-ai-engineer-[0-9a-f]+%2Fapply$/);
  await signIn(tab, { email });
  await expect(formHeading(tab, 'Senior AI Engineer')).toBeVisible();
  await tab.close();
  await formKept();
  // Still said after signing in, so the CV is not left out unnoticed, until a file is chosen again; that it goes with
  // the application is proven in useApplyController.test.ts and, on PostgreSQL and Azurite, tests/integration/src/apply.test.ts.
  await expect(upload).toHaveAccessibleDescription(chooseAgain);
  await chooseCv();
  await expect(page.getByText('CV uploaded.')).toBeVisible();
  await expect(upload).toHaveAccessibleDescription('PDF or Word, up to 10 MB. Optional.');
  await send(page).click();
  await expect(page.getByText('Application sent for Senior AI Engineer.')).toBeVisible();
});

test('Scenario: Consent target: Send is disabled until the box is ticked, with the reason shown', async ({ page }) => {
  await openApply(page, 'Senior AI Engineer');
  // AIV-P1-492: the consent text links the privacy notice, in a new tab so the form keeps what is filled in.
  await expect(page.getByRole('link', { name: 'Read the privacy notice (opens in a new tab)' })).toHaveAttribute(
    'href',
    '/privacy',
  );
  await expect(send(page)).toBeDisabled();
  await expect(page.getByText('Tick the box to agree before you send.')).toBeVisible();
  await expect(send(page)).toHaveAccessibleDescription('Tick the box to agree before you send.');
  await expectAccessible(page);
  await consent(page).check();
  await expect(send(page)).toBeEnabled();
  await send(page).click();
  await expect(page.getByText('Application sent for Senior AI Engineer.')).toBeVisible();
});

const pdf = { name: 'cv-sample.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') };
/** Drops a file on the CV drop zone the way a browser does (Playwright has no native file drag). */
const dropOnCv = async (page: Page, file: { name: string; mimeType: string; buffer: Buffer }) => {
  const data = await page.evaluateHandle(
    ({ name, mimeType, bytes }) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(bytes)], name, { type: mimeType }));
      return transfer;
    },
    { name: file.name, mimeType: file.mimeType, bytes: [...file.buffer] },
  );
  await page
    .getByRole('button', { name: 'Choose a file' })
    .locator('xpath=ancestor::div[contains(@class,"border-dashed")]')
    .dispatchEvent('drop', { dataTransfer: data });
};

test('Scenario: Evidence is optional: sending with no work links says evidence can be added later', async ({
  page,
}) => {
  await openApply(page, 'QA Automation Engineer');
  await consent(page).check();
  await send(page).click();
  await expect(page.getByText('Application sent for QA Automation Engineer.')).toBeVisible();
  await expect(
    page.getByText('You sent no links to your work. You can add evidence later, and the recruiter may ask for it.'),
  ).toBeVisible();
});

test('Scenario: A link that is not a web address is refused before anything is sent', async ({ page }) => {
  await openApply(page, 'Senior AI Engineer');
  await page.getByLabel(/^Retrieval/).fill('javascript:alert(1)');
  await consent(page).check();
  await send(page).click();
  await expect(page.getByText('Enter a web link, like https://example.com.')).toBeVisible();
  await expect(page.getByText('Application sent for')).toHaveCount(0);
});

for (const [file, payload, message] of [
  [
    'a 15 MB PDF',
    { name: 'cv-sample.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(15 * 1024 * 1024) },
    'This file is over 10 MB',
  ],
  [
    'an .exe file',
    { name: 'cv-sample.exe', mimeType: 'application/x-msdownload', buffer: Buffer.alloc(2048) },
    'Use a PDF or Word file',
  ],
] as const)
  test(`Scenario Outline: CV rejected clearly: ${file} shows "${message}" and nothing is uploaded`, async ({
    page,
  }) => {
    await openApply(page, 'Senior AI Engineer');
    let uploads = 0;
    await page.route(/blob\.core|:10000\//, (route) => (uploads++, route.abort()));
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Choose a file' }).click();
    // The picker's `accept` only filters the browser's dialog; a file chosen anyway is still refused.
    await (await chooser).setFiles({ ...payload, buffer: Buffer.from(payload.buffer) });
    await expect(page.getByRole('main').getByText(message)).toBeVisible();
    await expect(page.getByText('cv-sample')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Remove/ })).toHaveCount(0);
    expect(uploads).toBe(0);
  });

test('a job that is no longer open, or a slug no job had, answers 404', async ({ page }) => {
  const response = await page.goto('/jobs/no-longer-open-000000000000/apply');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'This job is no longer open' })).toBeVisible();
});

test('the URL and the page title carry none of what was typed or chosen', async ({ page }) => {
  await openApply(page, 'Senior AI Engineer', 'Omar Rahman');
  await page.getByLabel('Where you are based').fill('Dubai, UAE');
  await dropOnCv(page, pdf);
  await consent(page).check();
  for (const value of ['Omar', 'Dubai', 'cv-sample']) {
    expect(page.url()).not.toContain(value);
    expect(await page.title()).not.toContain(value);
  }
});
