import { expect, test, type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { expectAccessible } from './gallery.ts';
import { signIn } from './auth.ts';
import { AP, auditNote, inDemo } from './demo.ts';

// AIV-P2-029 and AIV-P2-030, J4 "ask on the ranking" and "confirm a move from the assistant": the Ask Credalent
// drawer on AP's "Demo" workspace (seed.ts), the model stubbed by ai-fixtures.json ("Question: …", keyed as the
// assistant module sends it: Sara is C1). Synthetic cast only.

type Ids = { job: string; sara: string; interview: string };
let ids: Ids;
test.beforeAll(async () => {
  ids = await inDemo(async (tx) => {
    // Sara's only interview is the Senior AI Engineer's Round 1 (seed.ts).
    const [row] = await tx.execute<Ids>(sql`select i.job_id as job, p.id as sara, i.id as interview
      from interviews.interview i join candidates.person p on p.id = i.candidate_id
      where p.display_name = 'Sara Al Qahtani' and i.round = 1 limit 1`);
    if (!row) throw new Error('seed.ts has no Senior AI Engineer Round 1 for Sara Al Qahtani');
    return row;
  });
});

/** Opens the drawer from the top bar, once the page has hydrated (a click before that is lost). */
async function openDrawer(page: Page) {
  const drawer = page.getByRole('dialog', { name: 'Credalent assistant' });
  await expect(async () => {
    await page.getByRole('button', { name: 'Ask Credalent', exact: true }).click();
    await expect(drawer).toBeVisible({ timeout: 1000 });
  }).toPass();
  return drawer;
}
const ask = async (page: Page, question: string) => {
  const drawer = page.getByRole('dialog', { name: 'Credalent assistant' });
  await drawer.getByLabel('Ask about what is on this page').fill(question);
  await drawer.getByRole('button', { name: 'Ask', exact: true }).click();
  return drawer;
};

test('Scenario: Asking a suggested question: the answer arrives with each citation a link to its evidence', async ({
  page,
}) => {
  await signIn(page, { email: AP });
  await page.goto(`/app/jobs/${ids.job}/candidates`);
  const drawer = await openDrawer(page);
  await drawer.getByRole('button', { name: 'Why is the first candidate ranked above the second?' }).click();
  await expect(drawer.getByText('Sara Al Qahtani authored 412 of 460 commits in an eval harness.')).toBeVisible();
  const evidence = drawer.getByRole('link', { name: /^Sara Al Qahtani · / });
  // The cited item's own anchor on the profile, not the section (AIV-P1-490).
  await expect(evidence).toHaveAttribute(
    'href',
    new RegExp(`^/app/candidates/${ids.sara}\\?job=${ids.job}#evidence-[0-9a-f-]{36}$`),
  );
  await expect(drawer.getByRole('link', { name: /^Senior AI Engineer · scoring guide v\d+$/ })).toHaveAttribute(
    'href',
    `/app/jobs/${ids.job}/rubric`,
  );
  await evidence.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sara Al Qahtani' })).toBeVisible();
});

// AIV-P1-530: the choice outlives a reload (a flag cookie the server reads), which only the running app can show.
test('Scenario: The assistant banner can be closed and brought back', async ({ page, context }) => {
  await signIn(page, { email: AP });
  await page.goto(`/app/jobs/${ids.job}/candidates`);
  const hide = page.getByRole('button', { name: 'Hide the assistant strip' });
  const show = page.getByRole('button', { name: 'Show assistant' });
  await expect(async () => {
    await hide.press('Enter', { timeout: 1000 });
    await expect(show).toBeFocused({ timeout: 1000 });
  }).toPass();
  await expect.poll(async () => (await context.cookies()).find((c) => c.name === 'cr_agent_banner')?.value).toBe('1');
  await page.reload();
  await expect(show).toBeVisible();
  await expect(hide).toHaveCount(0);
  await show.click();
  await expect(hide).toBeVisible();
});

test('Scenario: Loading and failure, and a refused rejection', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto(`/app/jobs/${ids.job}/candidates`);
  await openDrawer(page);
  const drawer = await ask(page, 'Is the assistant down?');
  await expect(drawer.getByRole('alert')).toHaveText('Ask Credalent is unavailable right now. Try again in a minute.');
  // The page keeps working behind it.
  await expect(page.getByRole('table', { name: 'Ranked candidates' })).toBeVisible();
  await ask(page, 'Reject the bottom three');
  await expect(drawer.getByText('Credalent does not reject anyone. A person decides.')).toBeVisible();
  // AIV-P1-490: the person's path, a link only.
  await expect(drawer.getByRole('link', { name: 'Open the ranking to decide.' })).toHaveAttribute(
    'href',
    `/app/jobs/${ids.job}/candidates`,
  );
  await expect(drawer.getByRole('button', { name: /^Confirm/ })).toHaveCount(0);
  // The refusal and its path, in both themes.
  await expectAccessibleInBothThemes(page);
});

test('Scenario: confirm a move from the assistant: a preview first, then the round is planned and nobody contacted', async ({
  page,
}) => {
  await signIn(page, { email: AP });
  await page.goto(`/app/candidates/${ids.sara}?job=${ids.job}`);
  await openDrawer(page);
  const drawer = await ask(page, 'Move Sara to Round 2');
  const card = drawer.getByRole('region', { name: 'Preview: move Sara Al Qahtani to Round 2' });
  await expect(card.getByText('Round 1 complete')).toBeVisible();
  await expect(card.getByText('Round 2 interview')).toBeVisible();
  await expect(
    card.getByText(/^The interviewer receives a scorecard with \d+ evidence-linked questions?\.$/),
  ).toBeVisible();
  const rounds = () =>
    inDemo((tx) =>
      tx.execute<{ round: number }>(
        sql`select round from interviews.interview where candidate_id = ${ids.sara} and job_id = ${ids.job} order by round`,
      ),
    ).then((rows) => rows.map((r) => r.round));
  expect(await rounds()).toEqual([1]);
  await expectAccessible(page);
  try {
    await card.getByRole('button', { name: 'Confirm move' }).click();
    await expect(drawer.getByText('Sara Al Qahtani is planned for Round 2. Nobody was contacted.')).toBeVisible();
    expect(await rounds()).toEqual([1, 2]);
    const [entry] = await inDemo((tx) =>
      tx.execute<{ note: string }>(
        sql`select ${auditNote} from audit.entry where action = 'assistant.confirmed' and subject_id = ${ids.sara} order by seq desc limit 1`,
      ),
    );
    expect(entry?.note).toMatch(/^Proposed by Credalent, confirmed by .+/);
  } finally {
    // Other specs read Sara's interviews: the planned round goes again.
    await inDemo((tx) =>
      tx.execute(
        sql`delete from interviews.interview where candidate_id = ${ids.sara} and job_id = ${ids.job} and round = 2`,
      ),
    );
  }
});

test('Scenario: The panel knows the job on its Decision page (AIV-P1-490)', async ({ page }) => {
  await signIn(page, { email: AP });
  await page.goto(`/app/jobs/${ids.job}/pack`);
  const drawer = await openDrawer(page);
  await expect(drawer.getByText('Context: Senior AI Engineer')).toBeVisible();
  await expect(drawer.getByText('Context: Decision packs')).toHaveCount(0);
  await expect(
    drawer.getByRole('button', { name: 'Who should I interview first for this job and why?' }),
  ).toBeVisible();
  await expectAccessibleInBothThemes(page);
});
