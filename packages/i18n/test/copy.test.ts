import { describe, expect, it } from 'vitest';
import en from '../messages/en.json' with { type: 'json' };
import bannedWords from '../src/bannedWords.json' with { type: 'json' };
import copyAllow from '../src/copyAllow.json' with { type: 'json' };
import { lintCopy } from '../src/copyLint.ts';
import { getTranslations, zoneLabel } from '../src/index.ts';

// Product voice rules for every user-facing message (AIV-P2-066, PRODUCT.md, AGENTS.md 1.7).
const flatten = (o: object, prefix = ''): [string, string][] =>
  Object.entries(o).flatMap(([k, v]) =>
    typeof v === 'string' ? [[prefix + k, v] as [string, string]] : flatten(v as object, `${prefix}${k}.`),
  );
const messages = flatten(en);
const withoutArgs = (text: string) => text.replace(/\{\w+\}/g, '');
const message = (key: string) => messages.find(([k]) => k === key)?.[1] ?? '';
const matching = (test: (text: string) => boolean) => messages.filter(([, text]) => test(text)).map(([key]) => key);

// "Role" is right where it names a workspace member's role, never a job.
const MEMBER_ROLE_KEYS = new Set([
  'planUsage.usage.membersCount',
  // An operator's role on the Credalent team (AIV-P2-230).
  'ops.bell.item.role_changed',
  'emails.operatorBell.count.role_changed',
  // An operator's role on the platform team (AIV-P2-198, ADR-029), never a job.
  'access.opsRole',
  'ops.audit.values.operatorRole',
  // The team list's Role column and the Roles page (AIV-P2-201, A-Roles.dc.html).
  'ops.team.rolesTab',
  'ops.team.columns.role',
  'ops.team.rolesPage.title',
  'ops.team.rolesPage.noCandidates',
  // A company's people (AIV-P2-204, A-WorkspacePeople.dc.html): a member's role in their workspace.
  'ops.companyPeople.columns.role',
  'ops.companyPeople.limits.see',
  // A person's page: the heading of their role choices (AIV-P2-203, A-TeamPerson.dc.html).
  'ops.team.person.role',
  // "Your role changed" to someone on the operator team (AIV-P2-203).
  'emails.operatorRoleChanged.subject',
  'emails.operatorRoleChanged.heading',
  'emails.operatorRoleChanged.body',
  // AIV-P2-207: who uses a seat, by their role in the workspace, never a job.
  'ops.workspaces.account.plan.refusals.seats_in_use',
  'emails.memberInvitation.preheader',
  'members.table.role',
  // AIV-P5-083: a member’s role, in support’s read of the setup.
  'ops.supportSetup.columns.role',
  // One person's page: the heading of their role choices (AIV-P2-212).
  'members.person.role',
  // Settings > Members and roles and its "What each role can do" (AIV-P1-108).
  'settings.nav.members',
  'members.section.title',
  // The team pages (AIV-P2-208, R-Team and R-Roles artboards): the Roles tab, page and the link to it.
  'members.team.rolesTab',
  'members.rolesPage.title',
  'members.rolesPage.link',
  'members.rolesPage.cardsLabel',
  // The groups page with no group (AIV-P2-216): what a member's role allows.
  'members.groups.emptyWhy',
  // "Add many at once" (AIV-P2-210, R-TeamImport artboard): the role a list gives each person.
  'members.import.hint',
  'members.import.columns.role',
  'members.import.problems.no_role',
  'members.import.problems.unknown_role',
  'members.import.fix.chooseRole',
  'members.import.fixFor.chooseRole',
  'members.import.roleMissing',
  'members.import.preview.roles',
  // The MCP tool whoami returns the member's own role (AIV-P1-226).
  'mcp.tools.whoami',
  // list_workspaces returns the member's role in each workspace (AIV-P1-229).
  'mcp.tools.list_workspaces',
  // The website's "Tell us the role you need" (AIV-P5-014): the Landing artboard's and the ticket's Gherkin wording, and the
  // team-inbox email that quotes it. Its fields and messages say "job".
  'home.roleFamilies.request.button',
  'home.roleFamilies.request.title',
  'emails.roleFamilyRequest.intro',
  // Inviting someone to another job (AIV-P2-023): the message and the closed-link line the ticket words.
  'invitations.message',
  'invitations.messageUnnamed',
  'invitations.messageDrafted',
  'invitations.messageDraftedUnnamed',
  'jobInvite.closed',
]);

// SAFETY: mutation check: put "Free to browse and apply. Always." back in candidate.home.free -> "Always." failed
describe('the message catalogue', () => {
  it('the privacy page says what Stripe may keep after a deletion (AIV-P4-029)', () => {
    expect(message('legal.privacy.processors.body')).toContain(
      'Deleting your account deletes your customer record at Stripe, which may keep the payment records the law requires of it.',
    );
  });

  it.each([
    // Build talk
    'next request',
    'packages/ai/evals',
    'opaque id',
    'in this environment yet',
    'golden cases',
    // Promises without a basis
    'about two minutes',
    'five or six',
    'answered in minutes',
    'interview fewer people',
    'Always.',
    'still honest',
    // One score notation, "68 of 100, up to 84", and one name per thing (AIV-P1-328)
    // SAFETY: mutation check: clientPack.simple.matchLabel back to "{match}% match" -> never says "% match" failed
    '% match',
    'match %',
    '% best',
    'evidence score',
    'industry pack',
  ])('never says "%s"', (phrase) => {
    expect(matching((text) => text.toLowerCase().includes(phrase.toLowerCase()))).toEqual([]);
  });

  it('says "job", "hiring owner" and "industry kit": never "role" for a job, "hiring manager" or "domain pack"', () => {
    expect(
      matching((text) => /\broles?\b/i.test(withoutArgs(text))).filter((key) => !MEMBER_ROLE_KEYS.has(key)),
    ).toEqual([]);
    expect(matching((text) => /hiring managers?|domain packs?/i.test(text))).toEqual([]);
  });

  it('says a load failure one way: "We could not load <thing>. Try again."', () => {
    expect(
      matching((text) => /could not (be )?load/i.test(text) && !/^We could not load .+\. Try again\.$/.test(text)),
    ).toEqual([]);
  });

  it('ends progress text with an ellipsis', () => {
    expect(
      matching((text) => /^(Loading|Saving|Reading|Checking|Uploading)\b/.test(text) && !text.includes('…')),
    ).toEqual([]);
  });

  it('hard-codes no year', () => {
    expect(matching((text) => /\b20\d\d\b/.test(text))).toEqual([]);
  });

  // AIV-P1-323: "proven" and "independently checked" claim more than a person can see; a score is "backed", work is "inspected".
  // SAFETY: mutation check: put "proven at {level} of 5" back in ranking.reason.backedLevel -> "never says proven" failed
  it('never says "proven", "proves" or "independently checked" in recruiter-facing text', () => {
    expect(matching((text) => /\b(un)?prov(en|es)\b|independently checked/i.test(withoutArgs(text)))).toEqual([]);
  });

  // AIV-P1-323: two trust words, "Inspected" and "Verified", and the DESIGN.md provenance labels in the app and on the site.
  it('uses the provenance labels and trust words of DESIGN.md: never "Independently corroborated" or "Candidate-submitted"', () => {
    expect(matching((text) => /independently|corroborated|candidate-submitted/i.test(text))).toEqual([]);
  });

  // AIV-P1-324: one strength vocabulary, defined once under evidence.strength.
  it('names a strength in one place: evidence.strength', () => {
    expect(
      messages.filter(([key]) => /(^|\.)strength\.(strong|medium|supporting|claim|none)$/.test(key)).map(([k]) => k),
    ).toEqual([
      'evidence.strength.strong',
      'evidence.strength.medium',
      'evidence.strength.supporting',
      'evidence.strength.claim',
      'evidence.strength.none',
    ]);
  });

  it('uses no semicolons, as the design canvas does: a full stop or a comma instead', () => {
    expect(matching((text) => text.includes(';'))).toEqual([]);
  });

  // AIV-P1-165 §15: the recruiter app uses plain words. The website (home), the candidate site and the operator
  // console keep their own copy for now.
  const RECRUITER = messages.filter(([key]) => !/^(home|candidate|ops)\./.test(key));
  it.each([
    'rubric',
    'backed score',
    'hatched',
    'upright mark',
    'independently corroborated',
    'candidate-submitted',
    'awaiting validation',
    'contradictory',
    'evidence coverage',
    "meets the job's need",
    'trade-off',
    'snapshot',
    'panel',
    'evidence profile',
    'confidence',
    'needs live verification',
    'structured screen',
    'evidence defence',
  ])('the recruiter app never says "%s"', (phrase) => {
    expect(RECRUITER.filter(([, text]) => text.toLowerCase().includes(phrase)).map(([key]) => key)).toEqual([]);
  });

  // SAFETY: mutation check: "Claim, not yet shown in work" written as "Not yet shown in work" -> this test failed
  it('keeps rule 1.6 in plain words: a claim is still called a claim, and its zero travels with it', () => {
    expect(message('evidence.provenance.claim')).toMatch(/^Claim\b/);
    for (const key of [
      'ranking.reason.claimLevel',
      'ranking.summary.explain.lead',
      'ranking.summary.explain.claimsOnly',
      'candidateProfile.claimLimit',
    ]) {
      expect(message(key), key).toMatch(/claim/i);
      expect(message(key), key).toMatch(/counts (0|zero)/i);
    }
  });

  // SAFETY: mutation check: "not yet checked" dropped from evidenceProfile.simple.strengthCv -> this test failed
  it('keeps rule 1.6 in Simple mode: a claim is always said to be from the CV and not yet checked', () => {
    for (const key of ['evidenceProfile.simple.strengthCv']) {
      expect(message(key), key).toMatch(/from the CV, not yet checked/);
    }
  });

  it('shows every score with its scale ("31 of 100")', () => {
    for (const key of ['score.backed', 'score.backedUpTo', 'score.backedUpToCompact', 'score.ofHundred']) {
      expect(message(key), key).toMatch(/\{(backed|score)\} of 100/);
    }
  });
});

describe('one candidate list (AIV-P2-154)', () => {
  it('no message names a talent pool', () => {
    expect(JSON.stringify(en)).not.toMatch(/talent.?pool/i);
  });
});

describe('Value dashboard jargon (AIV-P1-327)', () => {
  it('uses plain words: no internal jargon or "n/a" in any message', () => {
    expect(matching((text) => /North Star|Pilot pass line|\bn\/a\b/i.test(text))).toEqual([]);
  });
});

describe('the copy lint (AIV-P1-352)', () => {
  const banned = [{ word: 'rubric', use: 'scoring guide' }];
  const run = (value: string, allowed: { key: string; word: string; reason: string }[] = []) =>
    lintCopy({ a: { b: value } }, banned, allowed);

  // SAFETY: mutation check: the banned-word branch removed from lintCopy -> this test failed
  it('names the key, the banned word and the term to use', () => {
    expect(run('Approve the rubric.').errors).toEqual(['a.b: "rubric" is banned, say "scoring guide"']);
  });

  // SAFETY: mutation check: an unterminated tag made to swallow the rest of the text -> this test failed
  it('still checks the text after an unterminated tag or a lone "<"', () => {
    expect(run('Open <b the rubric').errors).toEqual(['a.b: "rubric" is banned, say "scoring guide"']);
    expect(run('1 < 2 and 3 > 2 "x"').errors).toEqual([expect.stringContaining('a.b: straight quote')]);
  });

  it.each(["don't", 'a "word"'])('fails on straight quotes: %s', (value) => {
    expect(run(value).errors).toEqual([expect.stringContaining('a.b: straight quote')]);
  });

  it('passes ICU escapes, plural blocks and tag attributes', () => {
    const value = "It''s {n, plural, one {# job} other {# jobs}} '{'x'}' <a href=\"/x\">link</a>";
    expect(run(value).errors).toEqual([]);
  });

  it('passes an explicit exception and prints its reason', () => {
    const result = run('Approve the rubric.', [{ key: 'a.b', word: 'rubric', reason: 'quoted route name' }]);
    expect(result).toEqual({ errors: [], notes: ['a.b: "rubric" allowed, quoted route name'] });
  });

  // SAFETY: mutation check: the time-without-zone check removed from lintCopy -> this test failed
  it('fails a time with no zone, and a hard-coded "Gulf time"', () => {
    expect(run('At {at, time, clock}.').errors).toEqual([expect.stringContaining('a.b: shows a time with no {zone}')]);
    expect(run('Times are in Gulf time.').errors).toEqual([expect.stringContaining('hard-codes "Gulf time"')]);
    expect(run('At {at, time, clock} {zone}.').errors).toEqual([]);
  });

  it('passes on the production catalogue with no exclusions', () => {
    expect(lintCopy(en, bannedWords, copyAllow)).toEqual({ errors: [], notes: [] });
    expect(copyAllow).toEqual([]);
  });

  it('keeps one sign-up label per side', () => {
    // Recruiter side: the buttons say "Create workspace"; the sign-in link and the branded page (AIV-P1-349) say "Create a workspace" and "Create your workspace".
    for (const key of ['home.nav.createWorkspace', 'access.noWorkspaceTitle', 'signup.submit'])
      expect(message(key), key).toBe('Create workspace');
    for (const key of ['home.createWorkspace']) expect(message(key), key).toBe('Create your workspace');
    expect(message('signIn.createWorkspace')).toBe('Create a workspace');
    // The candidate header says it too (AIV-P1-348: "Jobs", "Sign in" and "Create free account").
    for (const key of ['candidate.signup.create', 'candidate.signIn.createAccount', 'candidate.shell.createAccount'])
      expect(message(key), key).toBe('Create free account');
  });
});

// AIV-P1-353: one date and time format. A message names a token (day, fullDate, clock, weekday, weekdayLong) from
// packages/i18n/src/index.ts, never an ICU skeleton ("::dMMM") or the built-in short and medium styles.
// SAFETY: mutation check: put "{at, date, ::dMMM}" in desk.scorecardContext -> this test failed
describe('dates and times in messages', () => {
  it('use only the named tokens, never a skeleton', () => {
    expect(matching((text) => /\{\w+, (date|time), (::|short|medium|long)/.test(text))).toEqual([]);
  });

  // AIV-P1-353: a workspace in London reads "10:30 London time" in a message, never "Gulf time" or an IANA name.
  it('print the workspace zone in every time message', async () => {
    const at = new Date('2026-12-10T10:30:00Z');
    const t = await getTranslations('en', 'Europe/London');
    const zone = zoneLabel('Europe/London');
    expect(t('interviewJoin.when', { at, zone })).toBe('Thursday 10 December, 10:30 London time');
    expect(t('pickTime.booked', { at, zone })).toBe('Booked: Thursday 10 December, 10:30 London time.');
    expect(t('interviews.calendar.at', { at, zone })).toBe('10:30 London time');
    expect(zoneLabel('Asia/Dubai')).toBe('Gulf time');
  });

  it('never name the zone as UTC-less IANA text', () => {
    expect(matching((text) => /Asia\/Dubai|Europe\//.test(text))).toEqual([]);
  });
});
