import { expect, test, type Page } from '@playwright/test';
import { completeCandidateSignUp, newAddress, signIn } from './auth.ts';
import { expectAccessible, primaryButtons, themes } from './gallery.ts';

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
  await page.goto('/jobs');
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

for (const [job, first, second] of [
  ['Senior AI Engineer', 'Retrieval', 'Python'],
  ['QA Automation Engineer', 'Test automation design', 'Defect finding and reporting'],
  ['Real Estate Sales Consultant', 'Client needs', 'Negotiation'],
  ['Senior Software Engineer, Banking', 'System design in production', 'Code quality and testing'],
] as const)
  test(`Scenario Outline: ${job}: the work section asks for "${first}" and "${second}", and shows no weight`, async ({
    page,
  }) => {
    await openApply(page, job);
    const work = page.getByRole('region', { name: '3. Your work' });
    await expect(work.getByLabel(first)).toBeVisible();
    await expect(work.getByLabel(second)).toBeVisible();
    await expect(work.getByRole('textbox')).toHaveCount(2);
    await expect(page.getByRole('main')).not.toContainText(/weight|%|score/i);
  });

test('the form follows the artboard: three numbered sections, no Plus rows, one primary button', async ({ page }) => {
  await openApply(page, 'Senior AI Engineer');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['1. About you', '2. Your CV', '3. Your work']);
  await expect(page.getByText('PDF or Word, up to 10 MB.')).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText(/Plus|AED|a month|\/mo/i);
  await expect(primaryButtons(page)).toHaveCount(1);
  await expect(page.getByRole('main')).not.toContainText(/New here|free account/);
  await expect(page.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', /^\/jobs\/senior-ai-engineer-/);
});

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
  await page.keyboard.press('Tab');
  await expect(consent(page)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(consent(page)).toBeChecked();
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
    .getByRole('region', { name: 'New applications, strongest first pass first' })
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
  await page.getByLabel('What kind of work do you do?').selectOption({ label: 'QA and test automation' });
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

test('Scenario: Consent target: Send is disabled until the box is ticked, with the reason shown; the label is 44 px and its text toggles the box', async ({
  page,
}) => {
  await openApply(page, 'Senior AI Engineer');
  await expect(send(page)).toBeDisabled();
  await expect(page.getByText('Tick the box to agree before you send.')).toBeVisible();
  await expect(send(page)).toHaveAccessibleDescription('Tick the box to agree before you send.');
  const label = page.locator('label').filter({ has: consent(page) });
  expect((await label.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await label.getByText(/I agree that the hiring team/).click();
  await expect(consent(page)).toBeChecked();
  await expect(send(page)).toBeEnabled();
  await expect(page.getByText('Tick the box to agree before you send.')).toHaveCount(0);
  await label.getByText(/I agree that the hiring team/).click();
  await expect(consent(page)).not.toBeChecked();
  await consent(page).check();
  await send(page).click();
  await expect(page.getByText('Application sent for Senior AI Engineer.')).toBeVisible();
});

test('Scenario: Optional fields are marked: the location, the CV and each work link say Optional; the name and email do not', async ({
  page,
}) => {
  await openApply(page, 'Senior AI Engineer');
  await expect(page.getByText('Optional', { exact: true })).toHaveCount(3);
  for (const name of ['Where you are based', 'Retrieval', 'Python'])
    await expect(page.locator('label').filter({ hasText: name })).toContainText('Optional');
  for (const name of ['Full name', 'Email'])
    await expect(page.locator('label').filter({ hasText: name })).not.toContainText('Optional');
  await expect(page.getByText('PDF or Word, up to 10 MB. Optional.')).toBeVisible();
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

test('Scenario: CV drop zone: a dropped PDF shows its name, size and Remove; Remove clears it; Choose a file works by keyboard', async ({
  page,
}) => {
  await openApply(page, 'Senior AI Engineer');
  await dropOnCv(page, pdf);
  await expect(page.getByText('cv-sample.pdf')).toBeVisible();
  await expect(page.getByText('1 KB')).toBeVisible();
  await expect(page.getByText('CV uploaded.')).toBeVisible();
  await page.getByRole('button', { name: 'Remove cv-sample.pdf' }).click();
  await expect(page.getByText('cv-sample.pdf')).toHaveCount(0);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose a file' }).focus();
  await page.keyboard.press('Enter');
  await (await chooser).setFiles(pdf);
  await expect(page.getByText('cv-sample.pdf')).toBeVisible();
});

test('a name is asked for, with its own message', async ({ page }) => {
  await openApply(page, 'Senior AI Engineer');
  await consent(page).check();
  await page.getByLabel('Full name').fill('');
  await send(page).click();
  await expect(page.getByText('Enter your full name.')).toBeVisible();
  await expect(page.getByLabel('Full name')).toHaveAttribute('aria-invalid', 'true');
});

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

for (const theme of themes)
  test(`axe passes on the form and on the sent state (${theme})`, async ({ page, context }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
    await openApply(page, 'Senior AI Engineer');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expectAccessible(page);
    // The refused state: the consent reason and a refused CV on screen.
    await expect(page.getByText('Tick the box to agree before you send.')).toBeVisible();
    await dropOnCv(page, { name: 'cv-sample.exe', mimeType: 'application/x-msdownload', buffer: Buffer.alloc(2048) });
    await expect(page.getByText('Use a PDF or Word file')).toBeVisible();
    await expectAccessible(page);
    await dropOnCv(page, pdf);
    await expect(page.getByRole('button', { name: 'Remove cv-sample.pdf' })).toBeVisible();
    await expectAccessible(page);
    await consent(page).check();
    await send(page).click();
    await expect(page.getByText('Application sent for Senior AI Engineer.')).toBeVisible();
    await expectAccessible(page);
  });

test('at 390 px the form fits, the consent target stays 44 px and the drop zone does not overflow', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApply(page, 'Senior AI Engineer');
  await dropOnCv(page, pdf);
  await expect(page.getByRole('button', { name: 'Remove cv-sample.pdf' })).toBeVisible();
  const label = page.locator('label').filter({ has: consent(page) });
  expect((await label.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expectAccessible(page);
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
