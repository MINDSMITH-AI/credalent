import { expect, test, type Page } from '@playwright/test';
import { css, expectAccessible, themes } from './gallery.ts';

// AIV-P3-005, journey J5 step 4: each of the five synthetic jobs published by seed.ts, opened from the jobs list.
// AIV-P1-373: each lists only competencies of its family. AIV-P1-374: the evidence lines speak to the candidate, About
// the role, the Apply card, the company kept hidden by the descriptor, and the keyboard path.
const open = async (page: Page, title: string) => {
  await page.goto('/jobs');
  await page.getByRole('link', { name: title, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
};

for (const [title, employer, pay, competencies] of [
  [
    'Senior AI Engineer',
    'A BNPL fintech · DIFC, Dubai',
    'AED 35,000 to 48,000 a month',
    ['Retrieval', 'Python', 'Product judgement', 'Testing and quality'],
  ],
  [
    'QA Automation Engineer',
    'A logistics platform · Dubai, hybrid',
    'Pay band not disclosed',
    ['Test automation design', 'Defect finding and reporting', 'CI and release quality', 'Test strategy and risk'],
  ],
  [
    'Senior Product Manager, Payments',
    'A payments scale-up · Dubai Internet City',
    'AED 38,000 to 50,000 a month',
    ['Discovery', 'Prioritisation', 'Stakeholder alignment', 'Delivery'],
  ],
  [
    'Real Estate Sales Consultant',
    'A property brokerage · Dubai',
    'Pay band not disclosed',
    ['Client needs', 'Negotiation', 'Market knowledge', 'Follow-up discipline'],
  ],
  [
    'Senior Software Engineer, Banking',
    'A retail bank · Dubai',
    'Pay band not disclosed',
    ['System design in production', 'Code quality and testing', 'Reliability and operations', 'Delivery with a team'],
  ],
] as const) {
  test(`${title}: only its own family's competencies, each said to me, with its level`, async ({ page }) => {
    await open(page, title);
    await expect(page).toHaveURL(/\/jobs\/[a-z0-9-]+-[0-9a-f]{12}$/);
    // Scenario: Company stays hidden only when the employer chose it: the descriptor, never the name.
    await expect(page.getByText(`${employer} · Company not shown`, { exact: true })).toBeVisible();
    await expect(page.getByText('You need a free account to apply.')).toBeVisible();
    await expect(page.getByText(pay, { exact: true })).toBeVisible();
    const needs = page.getByRole('region', { name: 'What this job needs' });
    await expect(needs.getByRole('heading', { level: 3 })).toHaveText([...competencies]);
    // Scenario Outline (AIV-P1-373): "Testing and quality" only on an engineering job.
    if (title === 'Real Estate Sales Consultant' || title === 'Senior Product Manager, Payments')
      await expect(needs).not.toContainText('Testing and quality');
    // AIV-P1-374: the recruiter's third person never reaches the candidate.
    await expect(needs).not.toContainText(/\bthey\b|\btheir\b/i);
    await expect(needs.getByRole('listitem').first()).toContainText('4 of 5');
    // Private fields are never shown: no weight, client name, other candidate or score.
    await expect(page.getByRole('main')).not.toContainText(/weight|%|score/i);
    // seed.ts's client for the banking job: not on any page, nor in the data sent with it, nor in the address.
    expect((await page.content()).includes('Dune Logistics')).toBe(false);
    expect(page.url()).not.toMatch(/dune/i);
  });
}

test('Scenario Outline: Evidence expected speaks to the candidate', async ({ page }) => {
  await open(page, 'Senior AI Engineer');
  const needs = page.getByRole('region', { name: 'What this job needs' });
  for (const [competency, example] of [
    ['Retrieval', 'a search or retrieval system you built'],
    ['Python', 'code you wrote and kept running'],
  ] as const) {
    const row = needs
      .getByRole('listitem')
      .filter({ has: page.getByRole('heading', { name: competency, exact: true }) });
    await expect(row).toContainText(new RegExp(example, 'i'));
  }
});

test('Scenario: About the job, and a job whose employer added no description', async ({ page }) => {
  await open(page, 'Senior AI Engineer');
  const about = page.getByRole('region', { name: 'About the job' });
  await expect(about).toContainText('Build the assistant that answers customer and merchant questions');
  for (const fact of ['AI and LLM engineering', 'Permanent', 'Hybrid']) await expect(about).toContainText(fact);
  await open(page, 'Senior Software Engineer, Banking');
  const bare = page.getByRole('region', { name: 'About the job' });
  await expect(bare).toContainText('The employer has not added more yet.');
  await expect(bare).toContainText('Software engineering');
});

test('Scenario: Sticky Apply card on desktop, a bar fixed at the bottom on a 390 px screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await open(page, 'Senior AI Engineer');
  const apply = page.getByRole('link', { name: 'Apply for this job' });
  await expect(apply).toHaveCount(1);
  await page.getByRole('region', { name: 'How you will be judged' }).scrollIntoViewIfNeeded();
  await expect(apply).toBeInViewport();

  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, 'Senior AI Engineer');
  await expect(apply).toBeInViewport();
  const last = page.getByRole('region', { name: 'How you will be judged' }).getByRole('listitem').last();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(apply).toBeInViewport();
  // At the end the bar settles between the job and the footer: it hides neither the last line nor the footer's links.
  const [line, bar, footer] = await Promise.all([
    last.boundingBox(),
    page.getByRole('complementary', { name: 'Apply' }).boundingBox(),
    page.getByRole('contentinfo').boundingBox(),
  ]);
  expect((line?.y ?? 0) + (line?.height ?? 0)).toBeLessThanOrEqual(bar?.y ?? 0);
  expect((bar?.y ?? 0) + (bar?.height ?? 0)).toBeLessThanOrEqual(footer?.y ?? 0);
});

test('Scenario: Keyboard: Tab from the top reaches Apply with a visible ring', async ({ page }) => {
  await open(page, 'Real Estate Sales Consultant');
  const apply = page.getByRole('link', { name: 'Apply for this job' });
  await page.locator('body').focus();
  for (let i = 0; i < 30 && !(await apply.evaluate((a) => a === document.activeElement)); i++)
    await page.keyboard.press('Tab');
  await expect(apply).toBeFocused();
  expect(await css(apply, 'outline-style')).not.toBe('none');
});

test('the page states how candidates are judged and links to no unbuilt page', async ({ page }) => {
  await open(page, 'Senior AI Engineer');
  const judged = page.getByRole('region', { name: 'How you will be judged' });
  await expect(judged).toContainText('On work you can show. There is no test.');
  await expect(judged).toContainText(
    'What you state without evidence is treated as a claim, and you may be asked for more.',
  );
  await expect(judged).toContainText('A person makes every decision. Nobody is rejected automatically.');
  // AIV-P1-095: no CV check or Plans link until those pages are built; Apply is the only way on.
  await expect(page.getByRole('main').getByRole('link')).toHaveText(['Apply for this job']);
  // Signed out, Apply asks for the free account (AIV-P3-016).
  await page.getByRole('link', { name: 'Apply for this job' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Welcome back' })).toBeVisible();
});

test('Scenario: Closed job: a job that is no longer open answers 404 with a link to all jobs', async ({ page }) => {
  const response = await page.goto('/jobs/no-longer-open-000000000000');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: 'This job is no longer open' })).toBeVisible();
  await page.getByRole('link', { name: 'See all jobs' }).click();
  await expect(page).toHaveURL('/jobs');
});

for (const theme of themes)
  for (const [title, width] of [
    ['Senior AI Engineer', 1280],
    ['Real Estate Sales Consultant', 390],
  ] as const)
    test(`axe passes on ${title} at ${width} px (${theme})`, async ({ page, context }) => {
      await page.setViewportSize({ width, height: 844 });
      await context.addCookies([{ name: 'theme', value: theme, url: 'http://localhost:3200' }]);
      await open(page, title);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectAccessible(page);
    });
