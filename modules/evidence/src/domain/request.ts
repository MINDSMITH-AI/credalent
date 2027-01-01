// Evidence requests (AIV-P1-037): one request per candidate per job, naming only that candidate's open claims, with a
// follow-up policy. A person makes every first contact (AGENTS.md 1.5): only a user can send a draft; the system may
// only record what happens after (opened, answered, gone quiet).
import type { AsksFor } from './credentials.ts';
import { CV_ROLE_LIMIT, isBareLanguage } from './cv.ts';
import { isInterviewFinding, type EvidenceItem, type SourceKind } from './evidence.ts';

/** What a note the candidate wrote on the portal cannot show (AIV-P1-286). */
export const NOTE_LIMIT = 'The candidate’s own account: there is nothing to inspect behind it yet.';

export const REQUEST_STATUSES = ['draft', 'sent', 'opened', 'answered', 'quiet', 'closed'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

/**
 * A request item asks about an open claim, for evidence of a competency with nothing on file (AIV-P1-455), or for the
 * work behind a CV link Credalent could not open (`link`, AIV-P1-500).
 */
export const REQUEST_ITEM_KINDS = ['claim', 'ask', 'link'] as const;

/** How a sent request reached the candidate: Credalent's email, or a link the recruiter copied and sent (AIV-P1-204). */
export const REQUEST_CHANNELS = ['email', 'link'] as const;
export type RequestChannel = (typeof REQUEST_CHANNELS)[number];

/** How a request's email was not delivered (AIV-P1-170): refused for good by the provider, or bounced. */
export const DELIVERY_FAILURES = ['failed', 'bounced'] as const;
export type DeliveryFailure = (typeof DELIVERY_FAILURES)[number];

/** A link request still waiting for the candidate: the only kind whose link "Make a new link" may replace. */
export const REISSUABLE: readonly RequestStatus[] = ['sent', 'opened', 'quiet'];

/** Who moves a request: a signed-in user, or the system (the worker, the candidate portal). */
export type RequestActor = 'user' | 'system';

/** A follow-up policy: reminders `afterDays` apart, at most `maxCount` of them. */
export type FollowUpPolicy = { afterDays: number; maxCount: number };

/** The database refuses a higher `follow_up_max_count` (request_follow_up_check). */
const MAX_FOLLOW_UPS = 2;

/** A draft's policy until it is sent: after 2 days, at most twice. The send stores the workspace's (`followUpPolicy`). */
export const DEFAULT_FOLLOW_UP = { afterDays: 2, maxCount: 2 } as const;

/**
 * The workspace's follow-up settings (AIV-P1-051) as the policy a send stores and its preview states (AIV-P1-107).
 */
// shortcut: the setting allows up to 3 reminders but the database caps a request at MAX_FOLLOW_UPS, so 3 sends 2 (and
// the preview says twice); raise request_follow_up_check, the follow-up slot schema and this cap together if the owner
// wants 3.
export const followUpPolicy = (settings: {
  evidenceFollowUpAfterDays: number;
  evidenceFollowUpMax: number;
}): FollowUpPolicy => ({
  afterDays: settings.evidenceFollowUpAfterDays,
  maxCount: Math.min(settings.evidenceFollowUpMax, MAX_FOLLOW_UPS),
});

/** A request still waiting for the candidate: only these are reminded or flagged quiet (AIV-P1-040). */
export const WAITING: readonly RequestStatus[] = ['sent', 'opened'];

/**
 * What follow-up slot `slot` (1, 2, …) of a sent request does (AIV-P1-040): a reminder for each of its `maxCount`, then
 * the quiet flag one interval after the last, then nothing. With follow-up off (`maxCount` 0, every link request) the
 * first slot flags it quiet, so a candidate who goes quiet is shown without any email.
 */
export const followUpStep = (maxCount: number, slot: number): 'remind' | 'quiet' | null =>
  slot <= maxCount ? 'remind' : slot === maxCount + 1 ? 'quiet' : null;

/** When slot `slot` falls due: `afterDays` days apart, counted from the send. */
export const followUpDueAt = (sentAt: Date, afterDays: number, slot: number) =>
  new Date(sentAt.getTime() + slot * afterDays * 86_400_000);
export const PORTAL_TOKEN_DAYS = 30;

/** The candidate's upload page for a request (AIV-P1-041): the opaque, URL-safe portal token only (AGENTS.md 1.2). */
export const portalPath = (token: string) => `/r/${token}`;

const TRANSITIONS: Record<RequestStatus, Partial<Record<RequestStatus, RequestActor>>> = {
  // Sending is a person's decision; nothing else can make the first contact.
  draft: { sent: 'user', closed: 'user' },
  sent: { opened: 'system', answered: 'system', quiet: 'system', closed: 'user' },
  opened: { answered: 'system', quiet: 'system', closed: 'user' },
  answered: { closed: 'user' },
  quiet: { answered: 'system', closed: 'user' },
  closed: {},
};

/** True when `actor` may move a request from `from` to `to`. */
export function canMove(from: RequestStatus, to: RequestStatus, actor: RequestActor): boolean {
  return TRANSITIONS[from][to] === actor;
}

/** The provenances that mean "rests on a claim": Claim awaiting validation, To check in interview. */
const OPEN_CLAIM: readonly EvidenceItem['provenance'][] = ['claim', 'awaiting-defence'];
const SHOWN: readonly EvidenceItem['provenance'][] = ['submitted', 'corroborated'];

/**
 * One request item: an open claim (`itemId` the item it rests on, `claim` its excerpt), or a competency ask (AIV-P1-455):
 * `itemId` null and `claim` the approved rubric's "Evidence expected" line for a competency nothing on file speaks to.
 * An ask is the workspace's own words, never the candidate's, and counts zero until an answer is inspected (AGENTS.md 1.6).
 */
export type OpenClaim = {
  competencyId: string;
  itemId: string | null;
  claim: string;
  sourceId?: string | null;
  /** A person's wording of a claim or ask on the draft (AIV-P2-163): the upload page shows it in place of `claim`. */
  wording?: string | null;
  /** What a person asked it to be shown with (AIV-P1-561); absent or null: any work. */
  asksFor?: AsksFor | null;
  /**
   * The skills this item asks to be shown (AIV-P1-564), in the workspace's own words. An item asking only for skills
   * has an empty `claim`; absent or null: none.
   */
  skills?: SkillAsk[] | null;
};

/** One skill an item asks about: its id (`platform:key`), name and expected work, as the approved rubric words them. */
export type SkillAsk = { id: string; name: string; ask: string };

/**
 * A link item (AIV-P1-500): the work behind a CV link Credalent could not open. `sourceId` is that source, and also the
 * item's key (`competencyId`), so an answer keys on it; it names no competency and counts zero. `claim` is the address
 * as read from the link read when a view is built (candidate personal data), never stored on the item.
 */
export const linkItem = (sourceId: string, url = ''): OpenClaim => ({
  competencyId: sourceId,
  itemId: null,
  claim: url,
  sourceId,
});

/** A competency of the job's approved rubric as a request asks about it. */
export type AskableCompetency = { id: string; evidenceExpected: string; type?: 'mandatory' | 'desirable' };

/** A required skill of the approved rubric as a request asks about it (the jobs module's `ApprovedSkill`). */
export type AskableSkill = {
  source: string;
  skillKey: string;
  name: string;
  competencies: readonly string[];
  levelNeeded: number;
  levels: readonly (string | null)[];
};

/**
 * The items with each of these skills asked (AIV-P1-564): on the item of the first competency of `rubric`'s order it
 * sits under, or on a new item with no claim of its own. A skill under no competency of the rubric is left out. The ask
 * is the required level's description, else the competency's "Evidence expected".
 */
export function withSkillAsks(
  items: readonly OpenClaim[],
  skills: readonly AskableSkill[],
  rubric: readonly (AskableCompetency & { name: string })[],
): OpenClaim[] {
  const next = [...items];
  for (const skill of skills) {
    const under = new Set(skill.competencies.map((n) => n.trim().toLowerCase()));
    const competency = rubric.find((c) => under.has(c.name.trim().toLowerCase()));
    if (!competency) continue;
    const asked: SkillAsk = {
      id: `${skill.source}:${skill.skillKey}`,
      name: skill.name,
      ask: skill.levels[skill.levelNeeded - 1] || competency.evidenceExpected,
    };
    const at = next.findIndex((i) => i.competencyId === competency.id && !i.sourceId);
    const found = next[at];
    if (!found) next.push({ competencyId: competency.id, itemId: null, claim: '', skills: [asked] });
    else if (!found.skills?.some((s) => s.id === asked.id))
      next[at] = { ...found, skills: [...(found.skills ?? []), asked] };
  }
  return next;
}

/** What one stored request item asked about skills, and what came of it. */
export type SkillAskRecord = {
  candidateId: string;
  status: RequestStatus;
  sentAt: Date | null;
  ingestedAt: Date | null;
  skills: SkillAsk[];
  /** The candidate's answer on that item; null with none. */
  answer: { given: boolean; interview: boolean; at: Date } | null;
};

/** One skill already asked of one candidate (AIV-P1-564): it is never asked again. `at`: when it got that way. */
export type AskedSkill = {
  candidateId: string;
  skillId: string;
  state: 'requested' | 'submitted' | 'declined';
  at: Date;
  /** Their answer has been turned into evidence. */
  assessed: boolean;
};

/**
 * Each skill sent in a request, once per candidate: `declined` they chose the interview and gave nothing, `submitted`
 * they gave something and sent it, else `requested`. A draft never sent asked nothing. The latest send wins.
 */
export function askedSkills(records: readonly SkillAskRecord[]): AskedSkill[] {
  const found = new Map<string, AskedSkill>();
  for (const r of records.toSorted((a, b) => (a.sentAt?.getTime() ?? 0) - (b.sentAt?.getTime() ?? 0))) {
    if (!r.sentAt) continue;
    const answered = (r.status === 'answered' || r.ingestedAt !== null) && r.answer;
    const state = !answered
      ? 'requested'
      : answered.given
        ? 'submitted'
        : answered.interview
          ? 'declined'
          : 'requested';
    for (const { id } of r.skills)
      found.set(`${r.candidateId} ${id}`, {
        candidateId: r.candidateId,
        skillId: id,
        state,
        at: answered && state !== 'requested' ? answered.at : r.sentAt,
        assessed: r.ingestedAt !== null,
      });
  }
  return [...found.values()];
}

/** A competency ask: the rubric's "Evidence expected" line, never text from the client. */
export const competencyAsk = (c: AskableCompetency): OpenClaim => ({
  competencyId: c.id,
  itemId: null,
  claim: c.evidenceExpected,
});

/**
 * The competency asks of a draft (AIV-P1-466): one per competency of the approved rubric that nothing on file for the
 * job speaks to (no item linked to it at all), mandatory first, otherwise in the rubric's order. Beside open claims only
 * the mandatory ones are asked (AIV-P1-564): an open claim never hides an uncovered must-have. Empty when everything has
 * something on file.
 */
// shortcut: "unmet" here is nothing on file; a must-have backed below the needed level is asked only by the job-wide
// preview (`createDraftRequests`), which reads the assessment. Pass the assessment's unmet ids into this draft when
// recruiters miss them from one candidate's "Request evidence".
export function competencyAsks(
  jobId: string,
  competencies: readonly AskableCompetency[],
  items: readonly { competencies: readonly { jobId: string; competencyId: string }[] }[],
  claims: readonly OpenClaim[],
): OpenClaim[] {
  const onFile = new Set(
    items.flatMap((i) => i.competencies.filter((l) => l.jobId === jobId).map((l) => l.competencyId)),
  );
  const rank = (c: AskableCompetency) => (c.type === 'desirable' ? 1 : 0);
  return competencies
    .filter((c) => !onFile.has(c.id) && (claims.length === 0 || c.type !== 'desirable'))
    .toSorted((a, b) => rank(a) - rank(b))
    .map(competencyAsk);
}

/**
 * A GitHub profile the CV lists that Credalent could not read (AIV-P1-179), asked for as its own request item
 * (AIV-P1-210): "A public repository of your own work". It names no competency and is never read as evidence, so it
 * counts zero. The login is candidate personal data.
 */
export type ListedProfileItem = { expansionId: string; login: string };

/**
 * Whether a request asks about the candidate's work (AIV-P2-160, AIV-P2-163): a claim, a competency ask, a CV link, the
 * listed profile or the GitHub login to confirm, each of which can move a score. A request holding only the recruiter's
 * questions and the "Practical facts" block asks about nothing that scores, so it may go to someone held.
 */
export const asksAboutWork = (request: {
  items: readonly unknown[];
  listedProfile: ListedProfileItem | null;
  loginSourceId?: string | null;
}) => request.items.length > 0 || request.listedProfile !== null || !!request.loginSourceId;

/**
 * How many things a request asks the candidate for (My applications, AIV-P2-229): each item and question, the login to
 * confirm, and the "Practical facts" block as one thing, however many facts it asks.
 */
export const thingsAsked = (view: {
  items: readonly unknown[];
  confirmLogin: unknown;
  questions: readonly unknown[];
  facts: readonly unknown[];
}) => view.items.length + (view.confirmLogin ? 1 : 0) + view.questions.length + (view.facts.length ? 1 : 0);

// What may follow a role line that still names only a job held: "to Present" and month names, then punctuation, years
// and "at <Employer>". Anything else may be work, so it is asked about (AIV-P1-689).
const DATE_WORDS =
  /\b(?:to|until|present|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/gi;
// shortcut: "at Employer Built X" with no full stop reads as an employer's name, so it is not asked about; take the
// employer from the CV reading if pilot drafts miss work this way.
const ONLY_WHEN_AND_WHERE = /^[\s\p{P}\p{S}\p{N}]*(?:at(?:\s+[\p{Lu}&][\p{L}\p{M}'&-]*)+)?[\s\p{P}\p{S}\p{N}]*$/u;

/**
 * The candidate's open claims for one job: one per competency, from items that rest on a claim, oldest first. Items
 * linked to another job, or that are not claims, never appear, so a request names only this candidate's own claims.
 * A competency already shown by submitted or corroborated work at Medium or Strong is not asked about again.
 * A CV role line is skipped (AIV-P1-173): it names a job held, not work to show, and would take its competency's place
 * from the work claims below it. So is an item the mapping quoted as exactly such a line, or as that line followed
 * only by dates, punctuation, "at <Employer>" or "to Present" (AIV-P1-689); a longer or shorter quote is asked about. A competency only those rest on gets no line (its claimed range stays).
 */
// shortcut: a role line whose contradiction was resolved shows its resolution limit (repository `shownAs`), so it is
// asked for again (evidence.draftRequest@4 gives it an ask); compare the stored limit if that case shows up in the pilot.
export function openClaims(
  jobId: string,
  items: readonly (Pick<EvidenceItem, 'id' | 'excerpt' | 'provenance' | 'strength' | 'limit'> & {
    dateExcerpt?: string | null;
    source: { kind: SourceKind };
    competencies: readonly { jobId: string; competencyId: string; level: number }[];
  })[],
): OpenClaim[] {
  const shown = new Set(
    items
      .filter((i) => SHOWN.includes(i.provenance) && (i.strength === 'medium' || i.strength === 'strong'))
      .flatMap((i) => i.competencies.filter((l) => l.jobId === jobId && l.level > 0).map((l) => l.competencyId)),
  );
  const roles = items.filter((i) => i.limit === CV_ROLE_LIMIT);
  // shortcut: a job title the CV reading never listed as a role, or an employer written without "at", is still asked
  // about; widen if pilot drafts show one.
  const employment = (excerpt: string) =>
    roles.some((role) => {
      if (excerpt.trim() === role.excerpt.trim()) return true;
      if (!excerpt.startsWith(role.excerpt)) return false;
      const after = excerpt.slice(role.excerpt.length).replace(role.dateExcerpt || role.excerpt, ' ');
      return ONLY_WHEN_AND_WHERE.test(after.replace(DATE_WORDS, ' '));
    });
  // SAFETY: an interviewer's Not shown is their finding, never a claim to quote back to the candidate (AIV-P1-473).
  const open = items.filter(
    (item) =>
      OPEN_CLAIM.includes(item.provenance) &&
      item.limit !== CV_ROLE_LIMIT &&
      !employment(item.excerpt) &&
      !isInterviewFinding(item) &&
      item.competencies.some((link) => link.jobId === jobId),
  );
  // Quoted whole where another of her CVs holds the statement whole, whichever competency that one is on, so
  // `claimGroups` asks it once (AIV-P1-783).
  const whole = wholeStatements(open.map((item) => item.excerpt));
  const byCompetency = new Map<string, OpenClaim>();
  // Work asked about before a bare "Arabic (native)", which shows nothing to send (AIV-P1-800).
  const workFirst = open.toSorted((a, b) => Number(isBareLanguage(a.excerpt)) - Number(isBareLanguage(b.excerpt)));
  for (const item of workFirst)
    for (const link of item.competencies)
      if (link.jobId === jobId && !shown.has(link.competencyId) && !byCompetency.has(link.competencyId)) {
        const quoted = open.find((i) => i.excerpt === whole.get(item.excerpt)) ?? item;
        const itemId = quoted.excerpt === item.excerpt ? item.id : quoted.id;
        byCompetency.set(link.competencyId, { competencyId: link.competencyId, itemId, claim: quoted.excerpt });
      }
  return [...byCompetency.values()];
}

/** A shorter statement inside a longer one is too little to call the same line ("Python" in a sentence about Python). */
const PART_WORDS = 3;

/**
 * Each statement's whole one (AIV-P1-783): itself, or the longest that reads the same or holds it word for word, so a
 * line two merged CVs hold, once whole and once in parts, is one statement. Case, spacing and punctuation do not count.
 * The answer never depends on the order given: the send's check of the unedited template relies on it.
 */
export function wholeStatements(statements: readonly string[]): Map<string, string> {
  const read = [...new Set(statements)]
    .map((statement) => ({
      statement,
      words:
        statement
          .normalize('NFKC')
          .toLowerCase()
          .match(/[\p{L}\p{M}\p{N}+#]+/gu) ?? [],
    }))
    .toSorted((a, b) => b.words.length - a.words.length || (a.statement < b.statement ? -1 : 1));
  const wholes: { statement: string; text: string }[] = [];
  const whole = new Map<string, string>();
  for (const { statement, words } of read) {
    const text = ` ${words.join(' ')} `;
    const found =
      words.length > 0 && wholes.find((w) => w.text === text || (words.length >= PART_WORDS && w.text.includes(text)));
    if (!found) wholes.push({ statement, text });
    whole.set(statement, found ? found.statement : statement);
  }
  return whole;
}

/**
 * A request's items in the order a reader sees them (AIV-P1-466): the claims, then the competency asks, each mandatory
 * first, then heaviest, then in the rubric's order (claims too, AIV-P1-689); one off the rubric (a re-approval since)
 * comes last of its kind, then the link items (AIV-P1-500).
 * The store returns items by competency id, which says nothing to the recruiter or the candidate.
 */
export function inAskOrder<T extends Pick<OpenClaim, 'competencyId' | 'itemId' | 'sourceId'>>(
  items: readonly T[],
  rubric: readonly { id: string; type?: string; weightPercent?: number }[],
): T[] {
  const order = rubric
    .map((c, i) => ({ ...c, i }))
    .toSorted(
      (a, b) =>
        Number(a.type === 'desirable') - Number(b.type === 'desirable') ||
        (b.weightPercent ?? 0) - (a.weightPercent ?? 0) ||
        a.i - b.i,
    );
  const rank = (id: string) => {
    const at = order.findIndex((c) => c.id === id);
    return at === -1 ? order.length : at;
  };
  const byWeight = (kind: T[]) => kind.toSorted((a, b) => rank(a.competencyId) - rank(b.competencyId));
  return [
    ...byWeight(items.filter((i) => i.itemId !== null)),
    ...byWeight(items.filter((i) => i.itemId === null && !i.sourceId)),
    ...items.filter((i) => i.sourceId),
  ];
}

/** One ask of a request: a claim sentence, once, with every competency it rests on (AIV-P1-172); `itemId` null: an ask. */
export type ClaimGroup = {
  itemId: string | null;
  claim: string;
  competencyIds: string[];
  sourceId: string | null;
  /** A person's wording of the ask (AIV-P2-163), the same on every item of the group; null for none. */
  wording: string | null;
  asksFor?: AsksFor;
  skills?: SkillAsk[];
};

/**
 * A request's items grouped by claim sentence, in the request's order: a claim that maps to two competencies is asked
 * once, naming both. A competency ask is its own group, whatever its text. The request keeps one stored item per
 * competency; only the asking is grouped.
 * SAFETY: by the claim exactly as stored: a request sent before AIV-P1-783 holds parts of one statement as items of
 * their own, and joining them here would drop all but one of the answers she saved. `openClaims` joins them, on a draft.
 */
export function claimGroups(items: readonly OpenClaim[]): ClaimGroup[] {
  const groups = new Map<string, ClaimGroup>();
  for (const { competencyId, itemId, claim, sourceId = null, wording = null, asksFor, skills } of items) {
    const key = itemId === null ? `ask:${competencyId}` : `claim:${claim}`;
    const group = groups.get(key);
    if (group) {
      group.competencyIds.push(competencyId);
      if (skills?.length) group.skills = [...(group.skills ?? []), ...skills];
    } else
      groups.set(key, {
        itemId,
        claim,
        competencyIds: [competencyId],
        sourceId,
        wording,
        ...(asksFor && { asksFor }),
        ...(skills?.length && { skills: [...skills] }),
      });
  }
  return [...groups.values()];
}

/**
 * The portal's answers with each one given against one of a group's competencies copied to the group's others, so every
 * stored item of the claim carries the candidate's one answer. Any of them, not the first stored: the page lists a
 * claim under its heaviest competency (AIV-P1-689). Other answers pass unchanged (`answersFor` then refuses any that
 * name something else, or twice).
 */
export const spreadAnswers = (items: readonly OpenClaim[], answers: readonly PortalAnswer[]): PortalAnswer[] => {
  const groups = new Map(claimGroups(items).flatMap((g) => g.competencyIds.map((id) => [id, g.competencyIds])));
  return answers.flatMap((a) =>
    (groups.get(a.competencyId) ?? [a.competencyId]).map((id) => ({ ...a, competencyId: id })),
  );
};

/**
 * A candidate's answer to one request item on the upload portal (AIV-P1-041): a link, an uploaded file, a short note on
 * how they did it (AIV-P1-286), or "I would rather walk through it in the interview". Kept against the request as a
 * draft until it is sent. The note is their own words: a claim until corroborated.
 */
export type PortalAnswer = {
  competencyId: string;
  link: string | null;
  fileId: string | null;
  interview: boolean;
  /** Trimmed, 1 to `NOTE_MAX` characters; absent or null for none. */
  note?: string | null;
};

/** The longest note a candidate may write for one item (AIV-P1-286). */
export const NOTE_MAX = 2000;

/** A portal link opens its request while it is within its days and the request still waits for an answer. */
export const portalOpen = (status: RequestStatus, expiresAt: Date, now: Date): boolean =>
  (status === 'sent' || status === 'opened' || status === 'quiet') && now.getTime() < expiresAt.getTime();

/**
 * Where a request stands for the one status chip (AIV-P2-163), derived, never stored: `notDelivered` its email failed
 * (AIV-P1-170, only while still `sent`, as My desk lists it), `expired` its link stopped opening (`portalOpen`) with no
 * answer yet; an answer, a close or a draft is what it is.
 */
export type RequestState =
  'draft' | 'sentByEmail' | 'sentByLink' | 'opened' | 'answered' | 'quiet' | 'expired' | 'notDelivered' | 'closed';

export function requestState(
  request: { status: RequestStatus; sentChannel: RequestChannel; deliveryFailure?: DeliveryFailure | null | undefined },
  expiresAt: Date | null,
  now: Date,
): RequestState {
  const { status, sentChannel, deliveryFailure } = request;
  if (status === 'draft' || status === 'answered' || status === 'closed') return status;
  if (status === 'sent' && deliveryFailure) return 'notDelivered';
  if (expiresAt && !portalOpen(status, expiresAt, now)) return 'expired';
  if (status === 'sent') return sentChannel === 'link' ? 'sentByLink' : 'sentByEmail';
  return status;
}

/** The answers if each names one of the request's items, at most once; null when any names something else. */
export function answersFor(
  items: readonly Pick<OpenClaim, 'competencyId'>[],
  answers: readonly PortalAnswer[],
): PortalAnswer[] | null {
  const ids = new Set(items.map((i) => i.competencyId));
  const seen = new Set<string>();
  for (const { competencyId, note } of answers) {
    if (!ids.has(competencyId) || seen.has(competencyId)) return null;
    if (note !== undefined && note !== null && (note.trim() !== note || note.length === 0 || note.length > NOTE_MAX))
      return null;
    seen.add(competencyId);
  }
  return [...answers];
}

/**
 * The portal's answers split into the claim items' and the listed-profile item's (AIV-P1-210), which the page keys by
 * its expansion id. Null when the profile item is answered twice, with a file or a note: it takes a link or the interview choice.
 */
export function splitProfileAnswer(expansionId: string | null, answers: readonly PortalAnswer[]) {
  const profile = answers.filter((a) => a.competencyId === expansionId);
  if (profile.length > 1 || profile.some((a) => a.fileId !== null || a.note)) return null;
  return { claims: answers.filter((a) => a.competencyId !== expansionId), profile: profile[0] ?? null };
}

/** Ready to send: every item has a link, a file, a note, or the interview choice (which needs none of them). */
export const answeredAll = (items: readonly Pick<OpenClaim, 'competencyId'>[], answers: readonly PortalAnswer[]) =>
  items.every((item) =>
    answers.some(
      (a) => a.competencyId === item.competencyId && (a.interview || a.link !== null || a.fileId !== null || !!a.note),
    ),
  );

/** One thing the candidate sent (AIV-P1-042): a file or a link, once, with every competency it was given for. */
export type Submission =
  | { fileId: string; link: null; competencyIds: string[] }
  | {
      fileId: null;
      link: string;
      competencyIds: string[];
    };

/**
 * A sent request's answers as what to read and what waits for the interview: each file and each link once (the portal
 * copies one answer to every competency of its claim, and a candidate may give one file for two asks), and the
 * competencies the candidate chose to walk through in the interview ("I cannot share this").
 */
export function submissionsOf(answers: readonly PortalAnswer[]): { sent: Submission[]; deferred: string[] } {
  const sent = new Map<string, Submission>();
  const add = (key: string, make: () => Submission, competencyId: string) => {
    const found = sent.get(key) ?? make();
    if (!found.competencyIds.includes(competencyId)) found.competencyIds.push(competencyId);
    sent.set(key, found);
  };
  for (const { competencyId, fileId, link } of answers) {
    if (fileId !== null) add(`file:${fileId}`, () => ({ fileId, link: null, competencyIds: [] }), competencyId);
    if (link !== null) add(`link:${link}`, () => ({ fileId: null, link, competencyIds: [] }), competencyId);
  }
  return { sent: [...sent.values()], deferred: answers.filter((a) => a.interview).map((a) => a.competencyId) };
}

/** The notes the candidate wrote (AIV-P1-286), each once with every competency it was given for. */
export function notesOf(answers: readonly PortalAnswer[]): { note: string; competencyIds: string[] }[] {
  const notes = new Map<string, string[]>();
  for (const { competencyId, note } of answers)
    if (note) notes.set(note, [...new Set([...(notes.get(note) ?? []), competencyId])]);
  return [...notes].map(([note, competencyIds]) => ({ note, competencyIds }));
}
