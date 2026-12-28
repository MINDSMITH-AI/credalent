import { createAudit } from '@credalent/audit/composition';
import { withWorkspace } from '@credalent/db';
import { createDb, type Db } from '@credalent/db/client';
import { uuidv7 } from '@credalent/db/uuidv7';
import { createIdentity } from '@credalent/identity/composition';
import { createSupport } from '@credalent/support/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { signIn } from './auth.ts';
import { choose } from './choose.ts';
import { expectAccessible, hydrated } from './gallery.ts';

// AIV-P1-003, J1 step: Tariq, admin of the agency "Harbour Talent" (clients Falcon Pay and Dune Logistics, one job
// each), adds people from Team (AIV-P2-208, AIV-P2-209), and changes and removes them on their page (AIV-P2-212,
// AIV-P2-213); Faisal opens the invitation seed.ts sent him to all of Dune
// Logistics' jobs. The refusals (roles, last admin, no job, places, bad link) are tests/integration workspaces.test.ts
// and add-people.test.ts, and the form's own states AddPeople.test.tsx.

const INVALID = 'This invitation is no longer valid. Ask your workspace admin for a new one.';
const token = () => process.env['E2E_INVITE_TOKEN'] ?? '';

const openMembers = async (page: Page) => {
  await signIn(page, { email: 'tariq.agency@example.com' });
  await page.goto('/app/settings/members');
  await expect(page.getByRole('heading', { level: 1, name: 'Team' })).toBeVisible();
};
const row = (page: Page, ...texts: string[]) =>
  texts.reduce(
    (rows, text) => rows.filter({ hasText: text }),
    page.getByRole('table', { name: 'Members and open invitations' }).getByRole('row'),
  );
/** A member's row: not an open invitation for the same address. */
const memberRow = (page: Page, email: string) => row(page, email).filter({ hasNotText: 'Invited by' });
/**
 * "Add people" from the team list: the addresses and the role, `ticks` in "What can they see?", the preview, Confirm,
 * then back on the team list. Email leaves in this app, so each person is emailed their own link.
 */
const addPeople = async (page: Page, emails: string[], role: string, ticks: string[] = []) => {
  await page.getByRole('link', { name: 'Add people', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Add people' })).toBeVisible();
  const send = emails.length === 1 ? 'Send invitation' : `Send ${emails.length} invitations`;
  // Typed only once React has hydrated the field: before that the form counts nobody and the button stays off.
  const field = page.getByRole('textbox', { name: 'Work email' });
  await hydrated(field);
  await field.fill(emails.join(', '));
  await page.getByRole('radio', { name: new RegExp(`^${role}`) }).check();
  for (const tick of ticks) await page.getByRole('checkbox', { name: tick, exact: true }).check();
  await page.getByRole('button', { name: send }).click();
  await page
    .getByRole('dialog', { name: /^Preview: add / })
    .getByRole('button', { name: send })
    .click();
  await expect(
    page.getByText(emails.length === 1 ? '1 invitation sent.' : `${emails.length} invitations sent.`),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Back to Team' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Team' })).toBeVisible();
};
/** Presses a row's icon button (retried until React has hydrated) until `opens` shows; members are listed before invitations. */
const press = async (page: Page, email: string, button: string | RegExp, opens: Locator) => {
  await expect(async () => {
    await row(page, email).first().getByRole('button', { name: button }).click();
    await expect(opens).toBeVisible({ timeout: 1000 });
  }).toPass();
  return opens;
};

/** Runs `work` on Harbour Talent's rows, as the app's own database role. */
const inHarbour = async <T>(work: (db: Db, workspaceId: string, lina: string) => Promise<T>): Promise<T> => {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const identity = createIdentity(db, { trustedIssuer: 'https://unused.credalent.example' });
    const [lina] = await identity.findUsersByEmails(['lina@example.com']);
    const mine = lina ? await createWorkspaces(db, createAudit(db)).listMyWorkspaces(lina.id) : [];
    const harbour = mine.find((w) => w.name === 'Harbour Talent')?.id ?? harbourId;
    if (!lina || !harbour) throw new Error('Lina or Harbour Talent is not seeded');
    harbourId = harbour;
    return await work(db, harbour, lina.id);
  } finally {
    await db.$client.end();
  }
};
// Kept from before the removal: afterwards it is no longer one of hers.
let harbourId: string | undefined;

/** Lina's support request in Harbour Talent, through the modules' contracts (help.spec.ts proves the screen). */
const linaAsksForHelp = () =>
  inHarbour(async (db, workspaceId, lina) => {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const request = await workspaces.withWorkspace({ userId: lina }, workspaceId, (ctx) =>
      createSupport(workspaces, audit, () => new Date()).create(ctx, {
        subject: 'question',
        title: 'Where do I add a CV?',
        text: 'Synthetic question.',
        stuck: 'no_hurry',
        context: {},
        requestKey: uuidv7(),
      }),
    );
    return request.id;
  });

/** What the hand-over stored: whose request it is now, and the two audit entries, the removal last. */
const handedOver = (requestId: string) =>
  inHarbour(async (db, workspaceId, lina) =>
    withWorkspace(db, workspaceId, async (tx) => {
      const [asker] = await tx.execute<{ id: string }>(
        sql`select asker_user_id as id from support.request where id = ${requestId}`,
      );
      const user = asker && (await createIdentity(db, { trustedIssuer: '' }).getUser(asker.id, { tx }));
      const entries = await tx.execute<{ action: string }>(
        sql`select action from audit.entry where subject_id in (${requestId}, ${lina})
          and action in ('support.request_handed_over', 'member.removed') order by seq`,
      );
      return { asker: user?.email, actions: [...entries].map((e) => e.action) };
    }),
  );

test("Scenario: Invite a client's hiring owner to that client's jobs", async ({ page }) => {
  await openMembers(page);
  await addPeople(page, ['faisal@example.com'], 'Hiring owner', ["All of Dune Logistics' jobs"]);
  // seed.ts invited Faisal too: the newest invitation is listed first.
  const invited = row(page, 'faisal@example.com', 'Invited by you').first();
  await expect(invited.getByRole('cell')).toHaveText([
    /faisal@example\.com.*Invited by you/,
    'Hiring owner',
    'Dune Logistics',
    /^Invited today /,
    /Send again.*Take back/,
  ]);
  await expectAccessible(page);
});

test("Scenario: Accepting joins the workspace with the invited role and only that client's jobs", async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto(`/invite?token=${encodeURIComponent(token())}`);
  // The inviter's name leads the sentence (AIV-P2-209).
  await expect(page.getByText(/invited you to Harbour Talent as Hiring owner\.$/)).toBeVisible();
  await page.getByRole('link', { name: 'Continue with email' }).click();
  await expect(page).toHaveURL(/\/sign-in\?next=/);
  await signIn(page, { email: 'faisal@example.com' });
  await page.getByRole('button', { name: 'Join Harbour Talent' }).click();
  // AIV-P2-217: the welcome step, whose address carries nothing, then the jobs he was given.
  await expect(page).toHaveURL(/\/invite\/welcome$/);
  await expect(page.getByRole('heading', { level: 1, name: 'You are in, faisal' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'As a hiring owner you can' })).toBeVisible();
  // His jobs' scoring guides are not approved yet, so the link opens the tab they are on.
  await page.getByRole('link', { name: /^Look at your/ }).click();
  await expect(page).toHaveURL(/\/app\/jobs\?filter=drafts$/);
  // Used now: the same link does nothing.
  await page.goto(`/invite?token=${encodeURIComponent(token())}`);
  await expect(page.getByText(INVALID)).toBeVisible();
  // Tariq sees Faisal as an active hiring owner on Dune Logistics' jobs only. Which jobs he can open is proven in
  // tests/integration (workspaces.test.ts): hiring owners have no recruiter screens yet (AIV-P1-014 adds theirs).
  const admin = await browser.newPage({ baseURL: baseURL ?? '' });
  await openMembers(admin);
  await expect(memberRow(admin, 'faisal@example.com').getByRole('cell')).toHaveText([
    /faisal@example\.com/,
    'Hiring owner',
    'Dune Logistics',
    // His last-active time is written without being waited for, so it may not be there yet.
    /^(Today |Not yet$)/,
    'Open',
  ]);
  await admin.close();
});

/** "Open" on a member's row: their page (AIV-P2-212), by its heading, once React has hydrated its buttons. */
const openPerson = async (page: Page, email: string) => {
  await memberRow(page, email)
    .getByRole('link', { name: /^Open / })
    .click();
  await expect(page.getByText(new RegExp(`^${email.replaceAll('.', '\\.')} · in the team since`))).toBeVisible();
  await hydrated(page.getByRole('button', { name: 'Remove from team' }));
};

test("Scenario: Changing a member's jobs, on their page after a preview", async ({ page }) => {
  await openMembers(page);
  await openPerson(page, 'rami@example.com');
  await expect(page.getByRole('checkbox', { name: 'Staff Backend Engineer' })).toBeChecked();
  await page.getByRole('checkbox', { name: 'Staff Backend Engineer' }).uncheck();
  await page.getByRole('checkbox', { name: 'Senior Product Manager, Payments' }).check();
  await page.getByRole('button', { name: 'Save jobs' }).click();
  const preview = page.getByRole('dialog', { name: /^Change the jobs of / });
  await expect(preview.getByText('They will only see: Senior Product Manager, Payments.')).toBeVisible();
  await preview.getByRole('button', { name: 'Save jobs' }).click();
  await expect(preview).toBeHidden();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Team' }).click();
  await expect(row(page, 'rami@example.com').getByRole('cell').nth(2)).toHaveText('Senior Product Manager, Payments');
});

/** Whether Rami's access here works, as stored, and the last entry about him. */
const ramiStored = () =>
  inHarbour(async (db, workspaceId) =>
    withWorkspace(db, workspaceId, async (tx) => {
      const [stored] = await tx.execute<{ status: string; action: string }>(
        sql`select m.status, (select e.action from audit.entry e where e.subject_id = m.user_id order by e.seq desc limit 1) as action
          from workspaces.member m where m.user_id = (select id from identity."user" where email = 'rami@example.com')`,
      );
      return stored && { ...stored };
    }),
  );

/** Rami as the other specs and a retry know him, whatever the test reached. */
const resumeRami = () =>
  inHarbour(async (db, workspaceId) => {
    const [rami, tariq] = await Promise.all(
      ['rami@example.com', 'tariq.agency@example.com'].map(
        async (email) => (await createIdentity(db, { trustedIssuer: '' }).findUsersByEmails([email]))[0]?.id ?? '',
      ),
    );
    const workspaces = createWorkspaces(db, createAudit(db));
    await workspaces.withWorkspace({ userId: tariq ?? '' }, workspaceId, async (ctx) => {
      if ((await workspaces.getTeamMember(ctx, rami ?? ''))?.status === 'paused')
        await workspaces.resumeMember(ctx, rami ?? '');
    });
  });

// AIV-P2-212 "Pause and resume". What a paused person meets, and the resume, are tests/integration/src/team-person.test.ts.
test('pause a member, on their page after a preview', async ({ page }) => {
  await openMembers(page);
  await openPerson(page, 'rami@example.com');
  try {
    await page.getByRole('button', { name: 'Pause access' }).click();
    await page
      .getByRole('dialog', { name: /^Pause access for / })
      .getByRole('button', { name: 'Pause access' })
      .click();
    await expect(page.getByText('Paused', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Resume access' })).toBeVisible();
    expect(await ramiStored()).toEqual({ status: 'paused', action: 'member.paused' });
  } finally {
    await resumeRami();
  }
});

// AIV-P2-060 Scenario: The active-workspace pointer follows membership. Lina's active workspace was Gulf Talent Partners
// until she was removed from it (seed.ts), so she lands on her other workspace, Harbour Talent; removed from that too,
// she has none and gets the no-workspace page, never the 403 page. The mutation-checked proof is workspaces.test.ts.
// AIV-P2-213: she asked Credalent for help and waits for the answer, so Tariq takes that over first; the other kinds of
// work, and every refusal, are tests/integration/src/team-person.test.ts.
test('hand over and remove: her open work goes to him, then she is off the list and out of the workspace', async ({
  page,
  browser,
  baseURL,
}) => {
  const lina = await browser.newPage({ baseURL: baseURL ?? '' });
  await signIn(lina, { email: 'lina@example.com' });
  // seed.ts jobs have no approved scoring guide, so the Jobs list files them under Drafts.
  await lina.goto('/app/jobs?filter=drafts');
  await expect(lina.getByRole('heading', { level: 1, name: 'Jobs' })).toBeVisible();
  // Harbour Talent, not Gulf: the top bar names it with no switcher, as Gulf is no longer hers (AIV-P1-055), and only
  // Harbour's jobs carry clients.
  await expect(lina.getByRole('banner').getByText('Harbour Talent', { exact: true })).toBeVisible();
  await expect(lina.getByRole('button', { name: /^Switch workspace/ })).toHaveCount(0);
  await expect(
    lina.getByRole('article').filter({ hasText: 'Senior Product Manager, Payments' }).filter({ hasText: 'Falcon Pay' }),
  ).toHaveCount(1);

  const requestId = await linaAsksForHelp();
  await openMembers(page);
  await openPerson(page, 'lina@example.com');
  await page.getByRole('button', { name: 'Remove from team' }).click();
  const preview = page.getByRole('dialog', { name: /^Remove .+ from the team\?$/ });
  await expect(preview.getByText('What they did stays in the history with their name.')).toBeVisible();
  await expect(preview.getByRole('button', { name: 'Hand over and remove' })).toBeDisabled();
  await choose(preview.getByLabel('Give 1 support request to'), { label: 'tariq.agency' });
  await preview.getByRole('button', { name: 'Hand over and remove' }).click();
  await expect(page).toHaveURL(/\/app\/settings\/members$/);
  await expect(memberRow(page, 'lina@example.com')).toHaveCount(0);
  expect(await handedOver(requestId)).toEqual({
    asker: 'tariq.agency@example.com',
    actions: ['support.request_handed_over', 'member.removed'],
  });

  await lina.goto('/app/jobs');
  await expect(lina.getByRole('heading', { level: 1, name: 'Create workspace' })).toBeVisible();
  await expect(lina.getByRole('heading', { level: 1, name: 'Jobs' })).toHaveCount(0);
  await lina.close();
});

// AIV-P2-209 "Two recruiters": one send, an invitation row each. Sara's is then taken back; a run against a database
// that already holds Bilal's shows his newest first.
test('two recruiters are added in one send, each with their own invitation; taking one back asks first', async ({
  page,
}) => {
  await openMembers(page);
  await addPeople(page, ['sara@example.com', 'bilal@example.com'], 'Recruiter');
  await expect(row(page, 'sara@example.com', 'Invited by you')).toHaveCount(1);
  await expect(row(page, 'bilal@example.com', 'Invited by you').first().getByRole('cell')).toHaveText([
    /bilal@example\.com.*Invited by you/,
    'Recruiter',
    'All jobs',
    /^Invited today /,
    /Send again.*Take back/,
  ]);
  const card = await press(
    page,
    'sara@example.com',
    'Take back the invitation to s***@example.com',
    page.getByRole('dialog', { name: 'Take back the invitation to s***@example.com?' }),
  );
  await card.getByRole('button', { name: 'Take back' }).click();
  await expect(row(page, 'sara@example.com')).toHaveCount(0);
  await expect(page.getByText('The invitation to s***@example.com was taken back.')).toBeVisible();
});
