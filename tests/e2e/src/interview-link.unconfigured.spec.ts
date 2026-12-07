import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql, type SQL } from 'drizzle-orm';
import type { Page } from '@playwright/test';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { expect, test } from './csp.ts';
import { expectAccessible, hydrated, themes } from './gallery.ts';
import { approvedWorkspace, jobWithInterview } from './workspaces.ts';

// AIV-P1-307, a step of J3 with outbound email off, as on dev and in the pilot (the "unconfigured" app): Ayesha schedules
// Daniel Novak's Round 1, creates his interview page link, copies it and the invitation text to send herself, and Daniel
// opens the link. A workspace of its own. Synthetic cast (personas.md).

const NAMES = ['Daniel Novak', 'Huda Al Mansoori', 'Sara Al Qahtani'] as const;
type Name = (typeof NAMES)[number];

let creator: string;
let workspaceId: string;
let creatorUserId: string;
const interviewIds = new Map<string, string>();
const id = (name: Name) => interviewIds.get(name) ?? '';

/** Next week's day at `hour` in Dubai (UTC+4, no daylight saving). */
const at = (day: number, hour: number) => {
  const date = new Date(Date.now() + (6 + day) * 86_400_000).toISOString().slice(0, 10);
  return new Date(`${date}T${String(hour - 4).padStart(2, '0')}:00:00.000Z`);
};

/** Rows of the spec's workspace, as the app role (row-level security applies). */
async function rows<R extends Record<string, unknown>>(query: SQL): Promise<R[]> {
  const pool = createDb(databaseUrl, { max: 1 });
  try {
    const workspaces = createWorkspaces(pool, createAudit(pool));
    return await workspaces.withWorkspace(
      { userId: creatorUserId },
      workspaceId,
      async ({ tx }) => [...(await tx.execute<R>(query))] as R[],
    );
  } finally {
    await pool.$client.end();
  }
}
const links = (name: Name) =>
  rows<{ revoked: boolean }>(
    sql`select revoked_at is not null as revoked from interviews.candidate_links where interview_id = ${id(name)} order by created_at`,
  );
const emails = async () => (await rows<{ n: number }>(sql`select count(*)::int as n from notifications.message`))[0]?.n;
const audit = (name: Name) =>
  rows<{ action: string; after: Record<string, unknown> | null }>(
    sql`select action, after from audit.entry where subject_id = ${id(name)} and action like 'interview.invitation%' order by seq`,
  );

/** The page's address stays out of the page budget (30 views a minute, AIV-P1-199) other specs share. */
let nextAddress = 100;
const ownAddress = () => ({ 'x-forwarded-for': `198.51.100.${nextAddress++}` });

/** Schedules `name` for `time` from the list, and returns the preview that follows. */
async function schedule(page: Page, name: Name, time: Date) {
  await page.goto('/app/interviews?show=list');
  await expect(() => page.getByRole('button', { name: `Schedule ${name}` }).click({ timeout: 1000 })).toPass();
  const dialog = page.getByRole('dialog', { name: 'Schedule Round 1' });
  await dialog.getByLabel('Date').fill(time.toISOString().slice(0, 10));
  await dialog.getByLabel('Time (Asia/Dubai)').fill(`${String(time.getUTCHours() + 4).padStart(2, '0')}:00`);
  await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();
  return dialog.getByRole('region', { name: `Preview: invitation to ${name}` });
}

test.beforeAll(async () => {
  const stamp = Date.now();
  creator = `alex+interview-link-${stamp}@example.com`;
  ({ workspaceId, creatorUserId } = await approvedWorkspace(creator, `Interview link ${stamp}`));
  let jobId: string | undefined;
  for (const candidate of NAMES) {
    // No email address on record: the link needs none.
    const made = await jobWithInterview(
      { workspaceId, creatorUserId },
      { title: 'Senior AI Engineer', candidate, jobId },
    );
    jobId = made.jobId;
    interviewIds.set(candidate, made.interviewId);
  }
});

test.describe.configure({ mode: 'serial' });

test('Scenario: The same preview with "Create link", then the link and the text to copy, shown once, by keyboard', async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await signIn(page, { email: creator });
  const card = await schedule(page, 'Daniel Novak', at(1, 14));
  await expect(card).toContainText('Nothing changes until you confirm.');
  await expect(card.getByRole('button', { name: 'Create link' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Send invitation' })).toHaveCount(0);
  // "Not now" creates no link.
  await card.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByText('Scheduled. Nobody has been contacted.')).toBeVisible();
  expect(await links('Daniel Novak')).toEqual([]);

  // From the row: "Create interview link" opens the same preview.
  await page.getByRole('button', { name: 'Create interview link for Daniel Novak' }).click();
  const again = page.getByRole('dialog').getByRole('region', { name: 'Preview: invitation to Daniel Novak' });
  const create = again.getByRole('button', { name: 'Create link' });
  await hydrated(create);
  await create.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  const url = await dialog.getByLabel('Link to the interview page').inputValue();
  expect(new URL(url).pathname).toMatch(/^\/i\/[A-Za-z0-9_-]{43}$/);
  const text = await dialog.getByLabel('Invitation text to send with it').inputValue();
  expect(text).toContain('Dear Daniel,');
  expect(text).toContain(`Open your interview page:\n${url}`);
  expect(text).toMatch(/Ask us to delete your data: \S+\/l\/delete\/\S+/);
  await expect(
    dialog.getByText('Shown once. Send it to Daniel Novak yourself. Credalent has not emailed it.'),
  ).toBeVisible();
  // Copy puts each on the clipboard, and nothing is kept in browser storage.
  await dialog.getByRole('button', { name: 'Copy the link' }).click();
  await expect(dialog.getByText('Link copied.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
  await dialog.getByRole('button', { name: 'Copy the invitation text' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  // No email queued, and only the link's hash is stored.
  expect(await emails()).toBe(0);
  const token = url.split('/i/')[1] ?? '';
  const [found] = await rows<{ n: number }>(
    sql`select count(*)::int as n from interviews.candidate_links l where l::text like ${`%${token}%`}`,
  );
  expect(found?.n).toBe(0);
  // The audit log has the entry, with no token, link or text, as the last write.
  const entries = await audit('Daniel Novak');
  expect(entries).toEqual([{ action: 'interview.invitation_link_created', after: { replaced: false } }]);
  expect(JSON.stringify(entries)).not.toContain(token);
  const [last] = await rows<{ action: string }>(sql`select action from audit.entry order by seq desc limit 1`);
  expect(last?.action).toBe('interview.invitation_link_created');

  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(
    page.getByText('Link created. Send it to the candidate yourself. Credalent has not emailed it.'),
  ).toBeVisible();
  // The row says so, and never "Sent".
  await expect(page.getByText('Link created, not emailed')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Make a new interview link for Daniel Novak' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText(token);

  // The candidate, with no session, from the copied link.
  const candidate = await browser.newContext({
    ...(baseURL && { baseURL }),
    extraHTTPHeaders: ownAddress(),
  });
  try {
    const theirs = await candidate.newPage();
    await theirs.goto(new URL(url).pathname);
    await expect(theirs.getByRole('heading', { level: 1, name: 'Your interview' })).toBeVisible();
    await expect(theirs.getByRole('heading', { name: 'Before you join' })).toBeVisible();
    await expect(theirs.getByRole('heading', { name: 'Your answers about the call' })).toBeVisible();
  } finally {
    await candidate.close();
  }
});

test('Scenario: A new link replaces the old one, and two quick presses leave one working', async ({
  page,
  browser,
  baseURL,
}) => {
  expect(await links('Daniel Novak')).toEqual([{ revoked: false }]);
  await signIn(page, { email: creator });
  await page.goto('/app/interviews?show=list');
  await page.getByRole('button', { name: 'Make a new interview link for Daniel Novak' }).click();
  const create = page
    .getByRole('dialog')
    .getByRole('region', { name: 'Preview: invitation to Daniel Novak' })
    .getByRole('button', { name: 'Create link' });
  await hydrated(create);
  // Two presses at once: one request, and in any case one working link.
  await create.dblclick();
  const url = await page.getByRole('dialog').getByLabel('Link to the interview page').inputValue();
  const states = await links('Daniel Novak');
  expect(states.filter((l) => !l.revoked)).toHaveLength(1);
  expect(states).toHaveLength(2);
  const entries = await audit('Daniel Novak');
  expect(entries.at(-1)).toEqual({ action: 'interview.invitation_link_created', after: { replaced: true } });
  // The stored link is never shown again: closing drops it.
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('body')).not.toContainText(url.split('/i/')[1] ?? '');

  const candidate = await browser.newContext({ ...(baseURL && { baseURL }), extraHTTPHeaders: ownAddress() });
  try {
    const theirs = await candidate.newPage();
    await theirs.goto(new URL(url).pathname);
    await expect(theirs.getByRole('heading', { name: 'Before you join' })).toBeVisible();
  } finally {
    await candidate.close();
  }
});

for (const theme of themes)
  test(`Scenario: The link panel is axe clean, and a changed interview is refused (${theme})`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL ?? '' }]);
    await signIn(page, { email: creator });
    const name: Name = theme === 'light' ? 'Huda Al Mansoori' : 'Sara Al Qahtani';
    const card = await schedule(page, name, at(theme === 'light' ? 2 : 3, 10));
    await expectAccessible(page);
    // Someone moved it in another window: the posted slot is no longer the stored one.
    await rows(
      sql`update interviews.interview set scheduled_at = scheduled_at + interval '1 hour' where id = ${id(name)}`,
    );
    await card.getByRole('button', { name: 'Create link' }).click();
    await expect(card.getByRole('alert')).toHaveText('This interview has changed. Reload the page to see it.');
    expect(await links(name)).toEqual([]);
    // Reload, and make the link from the new time.
    await page.reload();
    await page.getByRole('button', { name: `Create interview link for ${name}` }).click();
    await page
      .getByRole('dialog')
      .getByRole('region', { name: `Preview: invitation to ${name}` })
      .getByRole('button', { name: 'Create link' })
      .click();
    await expect(page.getByRole('dialog').getByLabel('Link to the interview page')).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
  });
