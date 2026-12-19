import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';
import { choose, nativeOf } from './choose.ts';

export const themes = ['light', 'dark'] as const;

/**
 * Zero axe violations on the whole page, of any impact (stricter than serious and critical only, AIV-P0-032); a failure
 * names each rule, its impact and the selectors. The Next.js dev-tools badge is not ours.
 */
export async function expectAccessible(page: Page) {
  // Next streams an async generateMetadata title in after the content, so after router.refresh() the page can be
  // briefly untitled; audit the settled page. A page that never gets a title still fails here.
  await expect(page).toHaveTitle(/\S/);
  // A 150 ms fade (a dialog opening, a button enabling) reads as low contrast until it ends; a loading pulse never ends.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        // Not rendered (a closed <details>): it never runs, and axe does not read it.
        .filter((a) => (a.effect as KeyframeEffect | null)?.target?.checkVisibility() !== false)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  // Excluding the badge is not enough on a page Next streams after an error or a 404: the badge then sits first in the
  // body, and its docs link would be the page's first link, which axe's region rule reads to tell a skip link. No build
  // has the badge, so the audit runs on the page without it.
  await page.evaluate(() => document.querySelector('nextjs-portal')?.remove());
  const { violations } = await new AxeBuilder({ page }).exclude('nextjs-portal').analyze();
  expect(violations.map(({ id, impact, nodes }) => ({ id, impact, targets: nodes.map((n) => n.target) }))).toEqual([]);
}

/**
 * Presses Tab, then again while `next dev`'s dev-tools badge holds focus: on a page Next streams after an error or a
 * 404 the badge comes first in the body. No build has it.
 */
/** Tabs from the top of the page until `target` has focus (at most 40 stops), and says whether it is in view. */
export async function tabTo(page: Page, target: Locator) {
  for (let i = 0; i < 40 && !(await target.evaluate((el) => el === document.activeElement)); i++) await tab(page);
  await expect(target).toBeFocused();
  expect(await focusInView(page)).toBe('visible');
}

export async function tab(page: Page) {
  await page.keyboard.press('Tab');
  for (let i = 0; i < 5 && (await page.evaluate(() => !!document.activeElement?.closest('nextjs-portal'))); i++)
    await page.keyboard.press('Tab');
}

/**
 * Opens a collapsed competency of "Competency by competency" on a candidate's profile by keyboard (AIV-P1-257) and
 * returns its card; retried until React has hydrated.
 */
export async function openCard(page: Page, name: string) {
  const card = page.getByRole('article', { name, exact: true });
  await expect(async () => {
    await card.getByRole('button', { name: `Show the evidence for ${name}`, exact: true }).focus({ timeout: 500 });
    await page.keyboard.press('Enter');
    await expect(card.getByRole('button', { name: `Hide the evidence for ${name}`, exact: true })).toHaveAttribute(
      'aria-expanded',
      'true',
      { timeout: 500 },
    );
  }).toPass();
  return card;
}

/**
 * Waits until React has hydrated the control. Before that, a click is lost and an arrow key ticks the radio natively
 * while the list under it stays, so after a load or reload nothing is pressed until this passes.
 */
export const hydrated = (control: Locator) =>
  expect.poll(() => control.evaluate((el) => Object.keys(el).some((key) => key.startsWith('__reactProps')))).toBe(true);

const waiting = new WeakSet<Page>();
/**
 * Makes every later `goto` and `reload` of the page return only once React has hydrated its controls, as `hydrated` does
 * for one. A click, key press or text before that is lost or, on a checkbox, radio or field, kept by the browser alone,
 * and the test then fails at random on a loaded runner. After 10 s it warns and the test goes on.
 */
export function loadHydrated(page: Page) {
  if (waiting.has(page)) return;
  waiting.add(page);
  const live = () =>
    page
      .waitForFunction(
        () =>
          [...document.querySelectorAll('button, input:not([type=hidden]), select, textarea')].every((el) =>
            Object.keys(el).some((key) => key.startsWith('__reactProps')),
          ),
        undefined,
        { timeout: 10_000 },
      )
      .catch(() => console.warn('loadHydrated: a page was not hydrated after 10 s, the test goes on'));
  const { goto, reload } = page;
  page.goto = async (...args) => {
    const response = await goto.apply(page, args);
    await live();
    return response;
  };
  page.reload = async (...args) => {
    const response = await reload.apply(page, args);
    await live();
    return response;
  };
}

/** Ticks a box once React has hydrated it: before that the browser ticks it alone, and the page never hears of it. */
export async function tickBox(box: Locator) {
  await hydrated(box);
  await box.check();
}

/** Opens a collapsed section (the shared Accordion) by its toggle's name, once the page has hydrated (AIV-P1-551). */
export async function expand(page: Page, name: string) {
  const toggle = page.getByRole('button', { name, exact: true });
  await hydrated(toggle);
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

/** Opens every collapsed section whose toggle's name matches, once the page has hydrated (AIV-P1-551). */
export async function expandAll(page: Page, name: RegExp) {
  await expect(page.getByRole('button', { name }).first()).toBeVisible();
  const closed = page.getByRole('button', { name, expanded: false });
  await expect(async () => {
    while ((await closed.count()) > 0) await closed.first().click({ timeout: 1000 });
  }).toPass();
}

/** The page's primary buttons and button-styled links (ink fill): DESIGN.md allows one per view. */
export const primaryButtons = (page: Page) => page.getByRole('main').locator(':is(a, button).bg-action');

export const css = (locator: Locator, property: string) =>
  locator.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), property);

/** Whether the focused element is the topmost thing at its centre: in view, not under the drawer (WCAG 2.4.11). */
export const focusInView = (page: Page) =>
  page.evaluate(() => {
    const focused = document.activeElement;
    if (!focused || focused === document.body) return 'nothing focused';
    const box = focused.getBoundingClientRect();
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return top && focused.contains(top) ? 'visible' : `hidden: ${focused.outerHTML.slice(0, 80)}`;
  });
/**
 * Add a job opens on the description alone (AIV-P1-670): a first "Draft competencies" on a placeholder description, with no
 * job type to draft for, opens the job card (title, job type, seniority, owner) so a spec can fill it as before; the draft
 * the spec then asks for is the real one. The fake model reads no details from the placeholder.
 */
export async function describeJob(page: Page) {
  const draft = page.getByRole('button', { name: 'Draft competencies' });
  await hydrated(draft);
  await page.getByLabel('Job description').fill('Synthetic placeholder description.');
  await draft.click();
  await expect(page.getByLabel('Job type')).toBeVisible();
}

/**
 * Picks the job type and types the title on Add a job, retried until React has hydrated: a pick made before that is
 * reset when typing the title re-renders the controlled select (next dev).
 */
export async function pickJobTypeAndTitle(page: Page, title: string, label = 'AI and LLM engineering') {
  const type = page.getByLabel('Job type');
  await expect(async () => {
    await choose(type, { label });
    await page.getByLabel('Job title').fill(title);
    await expect(nativeOf(type)).not.toHaveValue('', { timeout: 500 });
  }).toPass();
}

/**
 * A ranking row's next step is the first item of its "More actions" menu (AIV-P1-685): opens the menu, checks the
 * first item's name against `step` (or, with `present` false, that it is not that step), and closes it again.
 */
export async function expectNextStep(row: Locator, name: string, step: RegExp, present = true) {
  const page = row.page();
  const first = page.getByRole('menuitem').first();
  // A press before the page hydrates is lost, so it is repeated until the menu is open.
  await expect(async () => {
    await row.getByRole('button', { name: `More actions for ${name}` }).click({ timeout: 1000 });
    await expect(first).toBeVisible({ timeout: 1000 });
  }).toPass();
  if (present) await expect(first).toHaveAccessibleName(step);
  else await expect(first).not.toHaveAccessibleName(step);
  await page.keyboard.press('Escape');
  await expect(first).toBeHidden();
}

/**
 * Chooses an item of a shared Menu by keyboard (AIV-P1-694): Enter on the trigger opens it on the first item, ArrowDown
 * walks to the item, Enter chooses it.
 */
export async function chooseFromMenu(page: Page, trigger: Locator, item: string | RegExp) {
  await hydrated(trigger);
  await trigger.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu');
  const choice = menu.getByRole('menuitem', { name: item, exact: typeof item === 'string' });
  await expect(choice).toBeVisible();
  // Radix moves focus a moment after the menu opens and after each arrow key (a timeout), so each step waits for it:
  // a key pressed before then is lost, or lands on the item after.
  await expect.poll(() => menu.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  const focused = () => page.evaluate(() => document.activeElement?.textContent ?? '');
  for (let i = 0; i < 10 && !(await choice.evaluate((el) => el === document.activeElement)); i++) {
    const from = await focused();
    await page.keyboard.press('ArrowDown');
    await expect.poll(focused).not.toBe(from);
  }
  await expect(choice).toBeFocused();
  await page.keyboard.press('Enter');
}

/** The candidate profile's "Actions" menu (AIV-P1-694): Compare, Correct name, Archive or Restore, Add a work link. */
export const profileActions = (page: Page) => page.getByRole('button', { name: 'Actions', exact: true });

/** An Interviews row's "More actions" menu button (AIV-P1-694): every action but the row's main one. */
export const interviewMore = (scope: Page | Locator, name: string) =>
  scope.getByRole('button', { name: `More actions for the interview with ${name}`, exact: true });
