import { expect, test, type Page } from '@playwright/test';
import { expectAccessibleInBothThemes, expectKeyboardPath } from './a11y.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';

// J7 step 1: the website hero (AIV-P5-001).

const scoreName = 'Backed score 72, up to 85 if her open claim holds';
const card = (page: Page) => page.locator('.mk-card');
// The counting number alone, not the caption beside it.
const count = (page: Page) => card(page).getByRole('img').locator('> span').first();

test('Scenario: The hero states the promise', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Hire on evidence, not claims.' })).toBeVisible();
  await expect(
    page.getByText('No tests to sit. No automatic rejections. A person makes every hiring decision.'),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Create your workspace' }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'See the product' })).toBeVisible();
});

// SAFETY: mutation check: removed aria-label={l.scoreName} from the score -> this test failed (no img with that name)
// AIV-P1-328 (D-23): the bar animates, the number never counts: it reads 72 before, during and after the intro.
test('Scenario: Only the bar animates; the score reads its final value under one unchanging name', async ({ page }) => {
  // A short phone screen puts the card well below the fold, so the intro always waits for the scroll: no race.
  await page.setViewportSize({ width: 390, height: 480 });
  await page.goto('/');
  // Hydrated and waiting below the fold; scrolling earlier would show the final card before the intro could start.
  await expect(card(page)).toHaveAttribute('data-stage', 'ready');
  await expect(count(page)).toHaveText('72');
  await card(page).scrollIntoViewIfNeeded();
  const score = page.getByRole('img', { name: scoreName });
  await expect(card(page)).toHaveAttribute('data-stage', 'play');
  await expect(count(page)).toHaveText('72');
  await expect(score).toHaveAccessibleName(scoreName);
  await expect(card(page).getByText('72 backed by evidence · up to 85 if her open claim holds')).toBeVisible();
  await expect(card(page).locator('mark')).toContainText('wrote 148 of 171 test cases');
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  // SAFETY: mutation check: removed the reducedMotion guard in playsIntro -> this test failed (score read 0)
  test('Scenario: Reduced motion shows the final state', async ({ page }) => {
    await page.goto('/');
    const score = page.getByRole('img', { name: scoreName });
    await expect(score).toBeVisible();
    await expect(count(page)).toHaveText('72', { timeout: 500 });
    await expect(card(page)).toHaveAttribute('data-stage', 'final');
    expect(
      await page
        .locator('.mk-rise')
        .first()
        .evaluate((el) => getComputedStyle(el).animationName),
    ).toBe('none');
  });

  for (const theme of themes) {
    test(`Scenario: Accessible and readable (${theme})`, async ({ page, context, baseURL }) => {
      await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
      await page.goto('/');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expectAccessible(page);
      await expect(card(page)).toHaveScreenshot(`website-hero-card-${theme}.png`);
    });
  }
});

test('Scenario: The demo person is labelled synthetic', async ({ page }) => {
  await page.goto('/');
  await expect(card(page).getByText('Illustrative candidate, synthetic data.')).toBeVisible();
});

test('Scenario: Calls to action', async ({ page }) => {
  await page.goto('/');
  // Where sign-up leads is signup.spec.ts (AIV-P1-059).
  const createLinks = page.getByRole('link', { name: 'Create your workspace' });
  // The hero and the pilot section.
  await expect(createLinks).toHaveCount(2);
  for (const link of await createLinks.all()) await expect(link).toHaveAttribute('href', '/signup');
  await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test('the header keyboard path reaches every link in order', async ({ page }) => {
  await page.goto('/');
  const names = [
    'Skip to content',
    'Credalent home',
    'How it works',
    'Job families',
    'Why trust it',
    'For candidates',
    'Sign in',
  ];
  for (const name of names) {
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name, exact: true }).first()).toBeFocused();
  }
});

// AIV-P1-360: on a phone the links sit behind a labelled Menu, the header stays one row.
test('Scenario: The header collapses behind Menu at 390 px and desktop is unchanged', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: 'Site', exact: true });
  const menu = page.getByRole('button', { name: 'Menu' });
  await page.goto('/');
  await expect(menu).toBeHidden();
  await expect(nav.getByRole('link', { name: 'How it works' })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(nav).toBeHidden();
  const header = page.getByRole('banner');
  expect((await header.boundingBox())?.height).toBeLessThan(80);
  await expect(header.getByRole('link', { name: 'Create workspace' })).toBeHidden();
  await expect(async () => {
    await menu.focus();
    await page.keyboard.press('Enter');
    await expect(menu).toHaveAttribute('aria-expanded', 'true', { timeout: 500 });
  }).toPass();
  await expect(nav.getByRole('link', { name: 'How it works' })).toBeFocused();
  await expect(nav.getByRole('link', { name: 'Create workspace' })).toBeVisible();
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(nav).toBeHidden();
  await expect(menu).toBeFocused();
});

// J7 step 2: how it works (AIV-P5-002).

test('Scenario: The three-line contrast', async ({ page }) => {
  await page.goto('/');
  for (const line of [
    'A CV tells you what someone claims.',
    'A test tells you how they do on a test.',
    'Their work tells you what they have done.',
  ]) {
    await page.getByText(line).scrollIntoViewIfNeeded();
    await expect(page.getByText(line)).toBeVisible();
  }
});

test('Scenario Outline: The five steps', async ({ page }) => {
  await page.goto('/');
  const section = page.getByRole('region', { name: 'From job description to a decision you can defend' });
  await expect(section.getByRole('listitem').getByRole('heading', { level: 3 })).toHaveText([
    'Agree what matters',
    'Collect the work',
    'See why each person ranks where they do',
    'Interview only what is not yet backed',
    'Decide with the pack in front of you',
  ]);
});

// SAFETY: mutation check: removed tabIndex={-1} from the How it works heading -> this test failed (focus stayed on the link)
test('Scenario: The header anchor scrolls here and moves focus to the heading', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('banner').getByRole('link', { name: 'How it works' }).click();
  const heading = page.getByRole('heading', { level: 2, name: 'From job description to a decision you can defend' });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  // Not hidden under the sticky header, once the smooth scroll has settled.
  const header = await page.getByRole('banner').evaluate((el) => el.getBoundingClientRect().bottom);
  let last = Number.NaN;
  await expect
    .poll(async () => {
      const top = await heading.evaluate((el) => el.getBoundingClientRect().top);
      const settled = top === last;
      last = top;
      return settled;
    })
    .toBe(true);
  expect(last).toBeGreaterThanOrEqual(header);
});

/** Every scroll reveal at full opacity: Playwright's toBeVisible and axe both pass over opacity 0, so read it. */
const revealOpacities = (page: Page) =>
  page.locator('.mk-reveal').evaluateAll((els) => [...new Set(els.map((el) => getComputedStyle(el).opacity))]);

test.describe('content never waits for a reveal', () => {
  test.describe('reduced motion', () => {
    test.use({ reducedMotion: 'reduce' });
    test('every section is fully visible without scrolling', async ({ page }) => {
      await page.goto('/');
      await expect.poll(() => revealOpacities(page)).toEqual(['1']);
      await expect(page.locator('[data-reveal]')).toHaveCount(0);
    });
  });

  test.describe('motion allowed', () => {
    test.use({ reducedMotion: 'no-preference' });
    test('sections are visible before and after scrolling, and the page does not shift', async ({ page }) => {
      await page.addInitScript(() => {
        const w = window as unknown as { cls: number };
        w.cls = 0;
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as unknown as { hadRecentInput: boolean; value: number }[])
            if (!e.hadRecentInput) w.cls += e.value;
        }).observe({ type: 'layout-shift', buffered: true });
      });
      await page.goto('/');
      await expect.poll(() => revealOpacities(page)).toEqual(['1']);
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 400) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 50));
        }
      });
      await expect.poll(() => revealOpacities(page)).toEqual(['1']);
      expect(await page.evaluate(() => (window as unknown as { cls: number }).cls)).toBeLessThanOrEqual(0.05);
    });
  });

  test.describe('no JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('every section is fully visible', async ({ page }) => {
      await page.goto('/');
      expect(await revealOpacities(page)).toEqual(['1']);
      await expect(page.getByRole('heading', { level: 1, name: 'Hire on evidence, not claims.' })).toBeVisible();
    });

    // AIV-P1-328 "The website prints the final number": the server-rendered card reads its final figures.
    test('the hero card reads 72 and "72 backed by evidence · up to 85"', async ({ page }) => {
      await page.goto('/');
      await expect(count(page)).toHaveText('72');
      await expect(card(page).getByText('72 backed by evidence · up to 85 if her open claim holds')).toBeVisible();
    });
  });

  test.describe('motion allowed, the hero card', () => {
    test.use({ reducedMotion: 'no-preference' });
    test('only the bar animates: the number reads 72 from the first frame', async ({ page }) => {
      await page.goto('/');
      await expect(count(page)).toHaveText('72', { timeout: 500 });
    });
  });
});

// J7 step 3: role families (AIV-P5-003).

test('Scenario Outline: The table lists evidence per role family', async ({ page }) => {
  await page.goto('/');
  const table = page.getByRole('table');
  for (const [family, evidence] of [
    ['QA and test automation', 'Test suites, bug reports, CI history, test plans'],
    ['Sales', 'Closed deals, client references, pipeline records, market write-ups'],
    ['Forward deployed engineering', 'Customer deployments, integration code, solution write-ups, customer references'],
    ['Technical writing and support', 'Published documentation, resolved tickets, help articles'],
  ] as const) {
    await expect(table.getByRole('row', { name: family })).toContainText(evidence);
  }
  // AIV-P1-483: the ten of version 1 and the three leadership job types the e2e setup publishes.
  await expect(table.getByRole('rowheader')).toHaveCount(13);
});

test('Scenario: No public work', async ({ page }) => {
  await page.goto('/');
  const note = page.getByText(
    'No public work? Many testers, analysts and support specialists have none. Credalent requests a short work sample scoped to the job instead.',
  );
  await note.scrollIntoViewIfNeeded();
  await expect(note).toBeInViewport();
  // Its reveal has finished: visible means full opacity, which toBeVisible alone does not check.
  await expect(note.locator('xpath=ancestor::*[contains(@class,"mk-reveal")]')).toHaveCSS('opacity', '1');
});

// J7 step 3: "Tell us the role you need" (AIV-P5-014). That the team inbox gets one email, the limit of five an hour and
// the honeypot are tests/integration/src/role-family-request.test.ts, on PostgreSQL.

const requestButton = (page: Page) => page.getByRole('button', { name: 'Tell us the role you need' });
/** A fresh synthetic address per run: the local database keeps every request, and five an hour is the limit. */
const visitor = () => `nadia.rahman+${Date.now()}@example.com`;

/** Opens the form by keyboard, once React has hydrated the button. */
async function openRequest(page: Page) {
  await page.goto('/');
  const button = requestButton(page);
  await button.scrollIntoViewIfNeeded();
  await hydrated(button);
  await button.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Tell us the role you need' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('Scenario: The button sits under the role table, last in the "This list is a start." row, on the keyboard path', async ({
  page,
}) => {
  await page.goto('/');
  const button = requestButton(page);
  await expect(button.locator('xpath=..')).toContainText('This list is a start.');
  await expect(button.locator('xpath=following-sibling::*')).toHaveCount(0);
  await expect(page.locator('.mk-reveal').filter({ has: button })).toHaveCSS('opacity', '1');
  // Every action on the website, this button among them, is a Tab stop with the visible focus ring.
  await expectKeyboardPath(page);
});

test('Scenario: Requesting a role family, by keyboard; the form and the thanks pass axe in light and dark', async ({
  page,
}) => {
  const dialog = await openRequest(page);
  await expect(dialog.getByLabel('Your name')).toBeFocused();
  await expectAccessibleInBothThemes(page);
  await page.keyboard.type('Nadia Rahman');
  await page.keyboard.press('Tab');
  await page.keyboard.type(visitor());
  await page.keyboard.press('Tab');
  await page.keyboard.type('Actuarial analyst');
  await page.keyboard.press('Tab');
  await expect(dialog.getByLabel('Anything we should know')).toBeFocused();
  // The honeypot is no Tab stop: the next one is Send.
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Send' })).toBeFocused();
  await page.keyboard.press('Enter');
  // Focus moves to the thanks, which replaced the Send button that had it.
  await expect(dialog.getByText('Thanks. We will reply within two working days.')).toBeFocused();
  await expectAccessibleInBothThemes(page);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(requestButton(page)).toBeFocused();
});

test('Scenario: Validation: sending without a work email says so, and keeps what was typed', async ({ page }) => {
  const dialog = await openRequest(page);
  await dialog.getByLabel('Your name').fill('Nadia Rahman');
  await dialog.getByLabel('Job').fill('Actuarial analyst');
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog.getByText('Enter a valid email address.')).toBeVisible();
  await expect(dialog.getByLabel('Work email')).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog.getByLabel('Job')).toHaveValue('Actuarial analyst');
  await expectAccessible(page);
});

test('the header "Job families" link moves focus to the section heading', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('banner').getByRole('link', { name: 'Job families' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Not only software engineers' })).toBeFocused();
});

// J7 step 4: trust, pilot promise and footer (AIV-P5-004).

test('Scenario Outline: The four principles', async ({ page }) => {
  await page.goto('/');
  const trust = page.getByRole('region', { name: 'Recommendations you can check. Decisions that stay yours.' });
  for (const [title, line] of [
    ['Every score cites its source', 'Open any assessment and see the exact commit, document or reference it rests on'],
    ['Claims are labelled as claims', 'Nothing is called verified unless a second source confirms it.'],
    ['Nobody is rejected automatically', 'Ranking orders your attention. Lower-ranked candidates stay visible'],
    ['Numbers say what they are', 'Observed, baseline or projection. If no hire has completed, the dashboard says so'],
  ] as const) {
    await expect(trust.getByRole('listitem').filter({ hasText: title })).toContainText(line);
  }
});

test('Scenario: The pilot promise', async ({ page }) => {
  await page.goto('/');
  const promise = page.getByText(
    'Run a pilot on one job. It passes if you hold 30% fewer interviews per hire than your own baseline. You bring the baseline, Credalent shows how the number was worked out.',
  );
  await promise.scrollIntoViewIfNeeded();
  await expect(promise).toBeInViewport();
  await expect(promise.locator('xpath=ancestor::*[contains(@class,"mk-reveal")]')).toHaveCSS('opacity', '1');
});

test('Scenario: Footer', async ({ page }) => {
  await page.goto('/');
  const footer = page.getByRole('contentinfo');
  await expect(footer.getByRole('link')).toHaveText([
    'How it works',
    'Job families',
    'Why trust it',
    'Sign in',
    'For candidates',
    'Privacy',
    'Terms',
    'Contact',
  ]);
  await expect(footer.getByText(`© ${new Date().getUTCFullYear()} Credalent`)).toBeVisible();
  await expect(footer.getByText('Data stays in the UAE')).toBeVisible();
});

test('Scenario: Anchors from the header', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('banner').getByRole('link', { name: 'Why trust it' }).click();
  const heading = page.getByRole('heading', {
    level: 2,
    name: 'Recommendations you can check. Decisions that stay yours.',
  });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
});

for (const theme of themes) {
  test(`the whole website passes axe once every section has revealed (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await page.goto('/');
    // Scroll through every reveal, so axe checks each section's colours at full opacity, not skipped at 0.
    for (const reveal of await page.locator('.mk-reveal').all()) {
      await reveal.scrollIntoViewIfNeeded();
      await expect(reveal).toHaveCSS('opacity', '1');
    }
    await expectAccessible(page);
  });
}
