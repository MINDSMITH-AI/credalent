import {
  CATALOGUE_KEY,
  COMPETENCY_ORIGINS,
  COMPETENCY_TYPES,
  isOffered,
  isRegionalHint,
  nameKey,
  packForJobType,
  PROTECTED_TRAITS,
  rebalanceWeights,
  SKILL_REQUIREMENTS_MAX,
  type CatalogueCompetency,
  type CatalogueContent,
  type Competency,
  type DomainDetection,
  type DraftedCompetency,
  type JobTypeDefault,
  type SuggestedCompetency,
} from '@credalent/jobs';
import { z } from 'zod';
import type { SaveFailure } from '@/features/shell/domain/saveFailure.ts';
import { FACT_FIELDS, type FactValues } from './jobFacts.ts';
import type { DetailsValues, NewJobState } from './jobNew.ts';

// Add a job, steps 2 and 3 "Competencies, drafted and suggested" and "Save to the job as its rubric" (AIV-P1-008 to
// AIV-P1-010), with the industry's pack suggestions (AIV-P1-064). Pure: no React, no I/O (ADR-003).

/** Where a drafted competency came from in the description: the sentence (or list line) and the quoted span in it. */
export type Excerpt = { text: string; start: number; end: number };

export type DraftCompetency = Pick<
  DraftedCompetency,
  'name' | 'evidenceExpected' | 'weightPercent' | 'levelNeeded' | 'type'
> & {
  /** Drafted from the description, suggested by Credalent, or added by the recruiter (by hand or from the starters). */
  origin: Competency['origin'];
  /** A suggestion's "Why:" sentence; null for any other competency. */
  why: string | null;
  /** Empty for a competency the recruiter added or took from the job type's starters, or from a domain pack. */
  excerpts: Excerpt[];
  /** The domain pack and catalogue version it came from; null for any other competency. */
  pack: { key: string; version: number } | null;
  /** The pack competency is deprecated (AIV-P1-555): still valid, but the recruiter is told to choose its replacement. */
  deprecated?: boolean;
};
/** `removed`: taken out of the rubric, kept on the page so it can be restored with its weight. */
export type DraftRow = DraftCompetency & { id: string; removed: boolean };

/**
 * A skill the draft suggests the job requires (AIV-P1-560): a catalogue or library skill the description states, under
 * the drafted competency it belongs with. It starts unticked; the recruiter keeps it, and nothing is approved.
 */
/** A null key is a stated skill the catalogue lacks: shown under its competency as "for review", not saved. */
export type SuggestedSkill = {
  key: string | null;
  source: 'platform' | 'workspace';
  name: string;
  competency: string;
  quote?: string;
  /** Not in the description: offered to pick (AIV-P1-696), saved only once the recruiter picks it. */
  suggested?: true;
};

/**
 * What reading the description for the job's title, company, location and work mode gave: the values to prefill, or why not.
 * `unavailable`: the AI failed, timed out or was refused, and the recruiter fills the card in.
 */
export type DetailsRead =
  { status: 'read'; values: DetailsValues; salaryUnreadable?: true } | { status: 'unavailable' };

/** What "Draft competencies" answers. Nothing is saved in any of them. */
export type DraftResult =
  | { status: 'idle' }
  | { status: 'invalid'; errors: NewJobState['errors'] }
  /**
   * The description was read but names no job type the catalogue offers and the workspace has no hiring focus to fall back
   * on (AIV-P1-670): the job card opens with what was read, and the recruiter picks one. Nothing is drafted.
   */
  | { status: 'needsJobType'; details: DetailsRead }
  /** No description to draft from. */
  | { status: 'empty' }
  /**
   * The drafted competencies, then the suggestions. `leftOutNonSkill`: a line asking for something that is not a skill
   * (a nationality, an age) was left out; `leftOutLine` is that line as the description writes it, or null (AIV-P1-289).
   */
  | {
      status: 'drafted';
      competencies: DraftCompetency[];
      leftOutNonSkill: boolean;
      leftOutLine: string | null;
      /** What the fairness guard renamed or left out besides, each with its reason (AIV-P1-484). */
      guardNotes: GuardNote[];
      /** The job type drafted for, which picks each pack's suggestions. */
      jobType: string;
      /** The hiring company's industry and the description sentence it rests on; null when none is clear. */
      industry: { key: string; excerpts: Excerpt[] } | null;
      /** Catalogue and library skills the description states (AIV-P1-560); absent when the search failed or timed out. */
      skills?: SuggestedSkill[];
      /** How many names outside the catalogue went to the operator's review queue: "1 suggestion needs platform review". */
      skillsForReview?: number;
      /** The skill search failed or ran out of time: the step says so (AIV-P1-688). */
      skillsUnavailable?: true;
      /** What reading the description for the job card gave (AIV-P1-670); absent on a redraft, which reads nothing again. */
      details?: DetailsRead;
    }
  /** The model failed, or its answer was rejected twice by the citation contract. */
  | { status: 'failed' }
  /** The workspace has used its daily AI budget. */
  | { status: 'budget' }
  /**
   * The competencies of an earlier job's rubric are the rows (AIV-P1-165); `from` is that job as the list named it.
   * `template`: they came from a role template instead (AIV-P1-559); `skipped` counts its competencies no longer offered.
   */
  | { status: 'copied'; from: string; template?: true; skipped?: number }
  /** That job or its rubric was not found, or the copy failed; nothing on the page changed. */
  | { status: 'copyFailed' }
  /** The call threw in the browser (a 403, the network); the rows already on the page stay (AIV-P2-064). */
  | { status: SaveFailure };

// A list item's opening marker ("- ", "* ", "• ", "1. ") at the start of a line.
const LIST_ITEM = /(?:^|\n)[ \t]*(?:[-*•]|\d+[.)])[ \t]+/g;
const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });

/** The sentence or list line of `text` holding [start, end), with the span's offsets within it. */
export function excerptOf(text: string, start: number, end: number): Excerpt {
  const segments = [...sentences.segment(text)];
  const first = segments.findLast((s) => s.index <= start) ?? { index: 0, segment: '' };
  const last = segments.findLast((s) => s.index < end) ?? first;
  const from = first.index;
  const sentence = text.slice(from, last.index + last.segment.length).trimEnd();
  // A list marker is layout, not the author's words (AIV-P1-484): the excerpt is the line holding the span, without it.
  let [a, b] = [0, sentence.length];
  for (const m of sentence.matchAll(LIST_ITEM)) {
    if (m.index + m[0].length <= start - from) a = m.index + m[0].length;
    else if (m.index >= end - from) b = Math.min(b, m.index);
  }
  return { text: sentence.slice(a, b).trimEnd(), start: start - from - a, end: end - from - a };
}

/** A drafted or suggested competency as the step shows it: its cited spans become excerpts of the description. */
export const toDraftCompetency = (
  description: string,
  c: DraftedCompetency | SuggestedCompetency,
): DraftCompetency => ({
  name: c.name,
  evidenceExpected: c.evidenceExpected,
  weightPercent: c.weightPercent,
  levelNeeded: c.levelNeeded,
  type: c.type,
  origin: c.origin,
  why: c.origin === 'suggested_by_aivera' ? c.why : null,
  excerpts: c.citations.map((citation) => excerptOf(description, citation.start, citation.end)),
  pack: null,
});

/**
 * Each competency's group of skills (AIV-P1-696), one tag per competency a skill serves, as the skill search placed them:
 * the description's stated skills and the suggestions to pick. A key the library does not hold is dropped, so a suggested or
 * stated name keeps the name alone, marked for review.
 */
export function placeSkills(
  found: readonly {
    key: string | null;
    name: string;
    competencies: readonly string[];
    quote?: string;
    suggested?: true;
  }[],
  library: readonly { key: string; name: string; source: SuggestedSkill['source'] }[],
): SuggestedSkill[] {
  return found.flatMap(({ key, name, competencies, quote, suggested }) => {
    const skill = key === null ? undefined : library.find((s) => s.key === key);
    if (key !== null && !skill) return [];
    return competencies.map((competency): SuggestedSkill => ({
      key: skill?.key ?? null,
      source: skill?.source ?? 'platform',
      name: skill?.name ?? name,
      competency,
      ...(quote && { quote }),
      ...(suggested && { suggested }),
    }));
  });
}

/** A catalogue skill the "Add a skill" box takes: its key, name and the other names it is known by. */
export type SkillOption = { key: string; name: string; names: readonly string[] };

/**
 * A skill shown as a tag under a competency (AIV-P1-670). `key` is a catalogue or library skill, which the save keeps under
 * the competency; null is a name the recruiter typed that the catalogue lacks, filed for the operator's review (AIV-P1-558)
 * and shown as a tag only until then (a skill with no key cannot be a requirement).
 */
export type SkillTag = {
  rowId: string;
  key: string | null;
  source: SuggestedSkill['source'];
  name: string;
  /** The description's words it was detected from (AGENTS.md 1.6); absent for one the recruiter added. */
  quote?: string;
  /** Offered, not picked (AIV-P1-696): shown as a pick, never saved. */
  suggested?: true;
};

/** The skills the description states, as tags under the rows their competency names. */
export function tagsFor(rows: readonly { id: string; name: string }[], skills: readonly SuggestedSkill[]): SkillTag[] {
  return skills.flatMap(({ competency, ...skill }) => {
    const row = rows.find((r) => nameKey(r.name) === nameKey(competency));
    return row ? [{ rowId: row.id, ...skill }] : [];
  });
}

/**
 * The tags as the save posts them (AIV-P1-696): each skill once, with where it comes from and every kept competency it sits
 * under now. Tags with no key, no kept competency, or only suggested are left out.
 */
export const skillsJson = (tags: readonly SkillTag[], rows: readonly { id: string; name: string }[]) => {
  const posted = new Map<string, { key: string; source: SkillTag['source']; competencies: string[] }>();
  for (const { rowId, key, source, suggested } of tags) {
    const row = rows.find((r) => r.id === rowId);
    if (!key || !row || suggested) continue;
    const id = `${source}:${key}`;
    const skill = posted.get(id) ?? { key, source, competencies: [] };
    if (!skill.competencies.includes(row.name)) skill.competencies.push(row.name);
    posted.set(id, skill);
  }
  return JSON.stringify([...posted.values()]);
};

const postedSkill = z.object({
  key: z.string().regex(CATALOGUE_KEY),
  source: z.enum(['platform', 'workspace']),
  competencies: z.array(z.string().max(120)).min(1).max(20),
});
/** The posted `skills` field (AGENTS.md 3.7); an empty list when absent, null when it is not valid. */
export function parseSkills(value: FormDataEntryValue | null): z.infer<typeof postedSkill>[] | null {
  if (value === null || value === '') return [];
  try {
    const parsed = z
      .array(postedSkill)
      .max(SKILL_REQUIREMENTS_MAX)
      .safeParse(JSON.parse(String(value)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** What a redraft changed in the competencies drawn from the description (AIV-P1-485); null when nothing differs. */
export type RedraftChange = {
  was: number;
  now: number;
  added: string[];
  removed: string[];
  renamed: { from: string; to: string }[];
};

/**
 * The names a new draft added, removed or renamed against the kept rows it replaces. A removed and an added row citing
 * the same first span of the description are one competency renamed.
 */
export function redraftChange(
  before: readonly DraftCompetency[],
  after: readonly DraftCompetency[],
): RedraftChange | null {
  const [was, now] = [
    before.filter((c) => c.origin === 'from_description'),
    after.filter((c) => c.origin === 'from_description'),
  ];
  const span = (c: DraftCompetency) => `${c.excerpts[0]?.text}|${c.excerpts[0]?.start}`;
  const gone = was.filter((c) => !now.some((n) => n.name === c.name));
  const fresh = now.filter((c) => !was.some((w) => w.name === c.name));
  const renamed = gone.flatMap((g) => {
    const to = g.excerpts.length ? fresh.find((f) => span(f) === span(g)) : undefined;
    return to ? [{ from: g.name, to: to.name }] : [];
  });
  const isRenamed = (name: string) => renamed.some((r) => r.from === name || r.to === name);
  const change = {
    was: was.length,
    now: now.length,
    added: fresh.map((c) => c.name).filter((n) => !isRenamed(n)),
    removed: gone.map((c) => c.name).filter((n) => !isRenamed(n)),
    renamed,
  };
  return change.added.length || change.removed.length || renamed.length || change.was !== change.now ? change : null;
}

/** The detected industry with its cited sentences; no detection (it failed) is no industry. */
export const toDetectedIndustry = (description: string, detection: DomainDetection | null) => ({
  industry:
    detection && detection.domain !== 'none'
      ? {
          key: detection.domain,
          excerpts: detection.citations
            .filter((c) => c.sourceId === 'description')
            .map((c) => excerptOf(description, c.start, c.end)),
        }
      : null,
});

/** The industries "Add industry skills" offers: the catalogue's, not retired. */
export const catalogueChoices = (catalogue: CatalogueContent) => ({
  packs: catalogue.packs
    .filter(isOffered)
    .map((p) => ({ key: p.key, label: p.label.en, deprecated: p.state === 'deprecated' })),
});
export type Choice = { key: string; label: string; deprecated?: boolean };

const fromPack = (c: CatalogueCompetency, key: string, version: number): DraftCompetency => ({
  name: c.name,
  evidenceExpected: c.evidence,
  weightPercent: 10,
  levelNeeded: c.levelNeeded,
  type: c.type,
  origin: 'domain_pack',
  why: null,
  excerpts: [],
  pack: { key, version },
  ...(c.state === 'deprecated' && { deprecated: true }),
});

/**
 * A pack's suggestions for the job type: its core competencies (AIV-P1-064), each recording the catalogue version they
 * are copied from. Regional hints are no longer suggested (AIV-P2-137).
 */
export function packCompetencies(catalogue: CatalogueContent, key: string, jobType: string): DraftCompetency[] {
  return (packForJobType(catalogue, key, jobType)?.core ?? []).map((c) => fromPack(c, key, catalogue.version));
}

/** "More from this pack": the pack's other competencies for the job type that no row is named like yet. */
export const morePackCompetencies = (
  catalogue: CatalogueContent,
  key: string,
  jobType: string,
  rows: readonly { name: string }[],
) =>
  (packForJobType(catalogue, key, jobType)?.more ?? [])
    .filter((c) => !rows.some((row) => nameKey(row.name) === nameKey(c.name)))
    .map((c) => fromPack(c, key, catalogue.version));

/**
 * The rows with the pack's suggestions swapped for `pack`: the previous pack's suggestions not added go, while one the
 * recruiter added stays (AIV-P1-482), and a pack competency named like a row already there (drafted from the
 * description, say) is not repeated.
 */
export function withPack<T extends DraftRow>(rows: readonly T[], pack: readonly T[]): T[] {
  const kept = rows.filter((row) => row.origin !== 'domain_pack' || !row.removed);
  const names = new Set(kept.map((row) => nameKey(row.name)));
  return [...kept, ...pack.filter((c) => !names.has(nameKey(c.name)))];
}

// shortcut: AIV-P1-009's generic industry suggestion ("Banking and payments domain", "Retail industry knowledge") is
// told apart by a name that ends so; give suggestions a kind in the prompt (with an eval run) if one still slips by.
const GENERIC_INDUSTRY = /\s(domain|industry)( knowledge| expertise)?$/i;

/**
 * The rows the step shows and saves: with an industry chosen, AIV-P1-009's generic industry suggestion gives way to the
 * pack's niche ones. It stays in the rows, so clearing the industry brings it back.
 */
export const visibleRows = <T extends DraftCompetency>(rows: readonly T[], industry: string | null): T[] =>
  rows.filter((row) => !industry || row.origin !== 'suggested_by_aivera' || !GENERIC_INDUSTRY.test(row.name));

/**
 * The row with the recruiter's change, or null when it is refused: regional knowledge is shown through evidence, so a
 * regional hint can only be desirable, never a mandatory requirement or a location filter (AGENTS.md 1.5).
 */
export function changeRow<T extends DraftCompetency>(
  catalogue: CatalogueContent,
  row: T,
  change: Partial<DraftCompetency>,
): T | null {
  const next = { ...row, ...change };
  return next.type === 'mandatory' && isRegionalHint(catalogue, next.name) ? null : next;
}

/** A starter row: the recruiter's own, with the default's weight, level and type. */
const starterRow = (
  name: string,
  evidenceExpected: string,
  d: Omit<JobTypeDefault, 'competency'>,
): DraftCompetency => ({
  name,
  evidenceExpected,
  weightPercent: d.weightPercent,
  levelNeeded: d.levelNeeded,
  type: d.type,
  origin: 'added_by_recruiter',
  why: null,
  excerpts: [],
  pack: null,
});

/**
 * The fallback when there is no draft: the job type's default competencies with their weight, level, type and expected
 * evidence (AIV-P1-683), for the recruiter to edit; a version before defaults gives its four starters at equal weights.
 */
export const starterCompetencies = (catalogue: CatalogueContent, jobType: string): DraftCompetency[] => {
  const type = catalogue.jobTypes.find((e) => e.key === jobType);
  if (type?.defaults.length)
    return type.defaults.map((d) => {
      const competency = catalogue.competencies.find((c) => c.key === d.competency);
      const name = competency?.name ?? d.competency;
      // A regional hint is shown through evidence, never required (ADR-013 point 11), whatever the default says.
      return starterRow(name, competency?.evidence ?? '', {
        ...d,
        type: isRegionalHint(catalogue, name) ? 'desirable' : d.type,
      });
    });
  return (type?.starterCompetencies ?? []).map((name) =>
    starterRow(name, '', { weightPercent: 25, levelNeeded: 3, type: 'mandatory' }),
  );
};

/**
 * A competency of an earlier job's rubric as a row of this job's draft (AIV-P1-165), field by field: what it is, never
 * who was assessed on it. It is the recruiter's own row from here on, so it names no pack and cites no description.
 */
export const copiedCompetency = (c: Competency): DraftCompetency => ({
  name: c.name,
  evidenceExpected: c.evidenceExpected,
  weightPercent: c.weightPercent,
  levelNeeded: c.levelNeeded,
  type: c.type,
  origin: 'added_by_recruiter',
  why: null,
  excerpts: [],
  pack: null,
});

/** A role template's competency as a row of this job's draft (AIV-P1-559): the recruiter's own row from here on. */
export const templateCompetency = (
  c: Pick<DraftCompetency, 'name' | 'evidenceExpected' | 'weightPercent' | 'levelNeeded' | 'type'>,
): DraftCompetency => ({
  ...c,
  origin: 'added_by_recruiter',
  why: null,
  excerpts: [],
  pack: null,
});

export const blankCompetency = (): DraftCompetency => ({
  name: '',
  evidenceExpected: '',
  weightPercent: 10,
  levelNeeded: 3,
  type: 'mandatory',
  origin: 'added_by_recruiter',
  why: null,
  excerpts: [],
  pack: null,
});

/** What the weights of the competencies still in the rubric add up to. */
export const weightsTotal = (rows: readonly DraftRow[]) =>
  rows.reduce((sum, row) => (row.removed ? sum : sum + row.weightPercent), 0);

/**
 * A suggestion: from Credalent or a domain pack. It starts out of the rubric, unticked, for the
 * recruiter to add (AIV-P1-289); while out, it is listed in full rather than as removed.
 */
export const isSuggestion = (row: Pick<DraftCompetency, 'origin'>) =>
  row.origin === 'suggested_by_aivera' || row.origin === 'domain_pack';

const validWeight = (weight: number) => Number.isInteger(weight) && weight >= 1 && weight <= 100;

/**
 * The rows with the kept ones' weights totalling 100 at once (AIV-P1-289): on a tick, a removal or a new row they
 * rebalance in proportion. The weights the recruiter typed (`typed`, latest last) hold their current value and the
 * other rows share the rest; when those rows cannot each get 1%, the oldest typed weight is let go, one at a time, and
 * with none held all are scaled. A weight that is not a whole percent from 1 to 100 changes nothing until it is
 * fixed (rowErrors names it).
 */
export function balanced<T extends DraftRow>(rows: readonly T[], typed: readonly string[] = []): T[] {
  const kept = rows.filter((row) => !row.removed);
  if (kept.length === 0 || !kept.every((row) => validWeight(row.weightPercent))) return [...rows];
  const fits = (ids: readonly string[]) => {
    const free = kept.filter((row) => !ids.includes(row.id));
    const room = 100 - kept.reduce((sum, row) => (ids.includes(row.id) ? sum + row.weightPercent : sum), 0);
    return free.length > 0 && room >= free.length ? { free, room } : null;
  };
  const ids = typed.filter((id) => kept.some((row) => row.id === id));
  let hold: ReturnType<typeof fits> = null;
  for (let i = 0; i < ids.length && !hold; i++) hold = fits(ids.slice(i));
  // The save's rule (rebalanceWeights), to the room the typed weights leave.
  const scaled = hold ? rebalanceWeights(hold.free, hold.room) : rebalanceWeights(kept);
  const byId = new Map(scaled.map((row) => [row.id, row]));
  return rows.map((row) => byId.get(row.id) ?? row);
}

/** At most this many competencies in a rubric: 12 drafted, 2 suggested, a pack's core, and room. */
export const RUBRIC_MAX = 30;

const competency = z.object({
  name: z.string().trim().min(1).max(120),
  evidenceExpected: z.string().trim().max(400),
  weightPercent: z.number().int().min(1).max(100),
  levelNeeded: z.number().int().min(1).max(5),
  type: z.enum(COMPETENCY_TYPES),
  origin: z.enum(COMPETENCY_ORIGINS),
  // The jobs module checks they are set exactly on `domain_pack` competencies, against the published catalogue.
  packKey: z.string().regex(CATALOGUE_KEY).nullable().default(null),
  packVersion: z.int().min(1).nullable().default(null),
});

/** The posted `rubric` field: the kept competencies in display order (AGENTS.md 3.7). Null when it is not valid. */
export function parseRubric(value: FormDataEntryValue | null): Competency[] | null {
  try {
    const parsed = z
      .array(competency)
      .min(1)
      .max(RUBRIC_MAX)
      .safeParse(JSON.parse(String(value)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The kept competencies as the `rubric` field posts them: no ids, excerpts, why or removed rows. */
export const rubricJson = (rows: readonly DraftRow[]) =>
  JSON.stringify(
    rows
      .filter((row) => !row.removed)
      .map(({ name, evidenceExpected, weightPercent, levelNeeded, type, origin, pack }) => ({
        name,
        evidenceExpected,
        weightPercent,
        levelNeeded,
        type,
        origin,
        packKey: pack?.key ?? null,
        packVersion: pack?.version ?? null,
      })),
  );

export type RowErrors = Record<string, { name?: true; weight?: true }>;

/** A row's fields to fix: a name, and a weight that is a whole percent from 1 to 100; null when there is none. */
export function rowError(row: DraftCompetency): RowErrors[string] | null {
  const weight = validWeight(row.weightPercent);
  return row.name.trim() && weight
    ? null
    : { ...(!row.name.trim() && { name: true }), ...(!weight && { weight: true }) };
}

/** The kept rows' fields to fix before saving. */
export function rowErrors(rows: readonly DraftRow[]): RowErrors {
  const errors: RowErrors = {};
  for (const row of rows) {
    const error = !row.removed && rowError(row);
    if (error) errors[row.id] = error;
  }
  return errors;
}

/**
 * What "Balance the others" proposes (AIV-P1-482): the rows whose weight changes, from and to. The weights the recruiter
 * typed hold (`balanced`); nothing changes until the recruiter confirms.
 */
export const balanceProposal = (rows: readonly DraftRow[], typed: readonly string[]) => {
  const next = balanced(rows, typed);
  return {
    rows: next,
    changes: next.flatMap((row, i) =>
      row.weightPercent === rows[i]?.weightPercent
        ? []
        : [{ name: row.name, from: rows[i]?.weightPercent ?? 0, to: row.weightPercent }],
    ),
  };
};

const guardNote = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('renamed'), from: z.string(), to: z.string() }),
  z.object({ kind: z.literal('left_out'), line: z.string(), reason: z.enum(['pedigree', 'years', 'time', 'place']) }),
  // A line that asks for a gender, an age, a marital status, a nationality or a photo (AIV-P1-773).
  z.object({
    kind: z.literal('protected'),
    line: z.string(),
    asks: z.array(z.enum(PROTECTED_TRAITS)),
    // The drafted items that rested on this line alone and were dropped.
    dropped: z.array(z.string()).default([]),
  }),
]);
export type GuardNote = z.infer<typeof guardNote>;

const excerpt = z.object({ text: z.string(), start: z.number(), end: z.number() });
const draftRow = z.object({
  id: z.string(),
  name: z.string().max(120),
  evidenceExpected: z.string().max(400),
  weightPercent: z.number(),
  levelNeeded: z.number().int().min(1).max(5),
  type: z.enum(COMPETENCY_TYPES),
  origin: z.enum(COMPETENCY_ORIGINS),
  why: z.string().nullable(),
  excerpts: z.array(excerpt),
  pack: z.object({ key: z.string(), version: z.number() }).nullable(),
  deprecated: z.exactOptional(z.boolean()),
  removed: z.boolean(),
});

// No length or count bounds: the page sets none on a name, a quote or how many tags a competency has, and a draft that
// fails to parse is discarded whole (AIV-P1-743).
const skillTag = z.object({
  rowId: z.string(),
  key: z.string().nullable(),
  source: z.enum(['platform', 'workspace']),
  name: z.string(),
  quote: z.exactOptional(z.string()),
  suggested: z.exactOptional(z.literal(true)),
}) satisfies z.ZodType<SkillTag>;

type FactShape = Record<keyof FactValues, z.ZodDefault<z.ZodString>>;

/**
 * Add a job as this tab keeps it through a refresh (AIV-P1-481): the job fields, the rows, their skill tags and what they
 * came from. The workspace's own job text, never candidate data (AGENTS.md 1.2). Read back through this schema; anything
 * else is no draft.
 */
export const keptDraftSchema = z.object({
  values: z
    .record(
      z.enum(['jobType', 'title', 'description', 'team', 'clientId', 'location', 'hiringOwnerUserId']),
      z.string(),
    )
    // A draft kept before AIV-P1-670 has no work mode or notes.
    .and(z.object({ workMode: z.string().default(''), notes: z.string().default('') }))
    // A draft kept before AIV-P1-775 has no close day.
    .and(z.object({ applicationsCloseOn: z.string().default('') }))
    // A draft kept before AIV-P1-556 has no seniority: not set.
    .and(z.object({ seniorityTrack: z.string().default(''), seniorityLevel: z.string().default('') }))
    // A draft kept before AIV-P1-687 has none of the job's other details.
    .and(z.object(Object.fromEntries(FACT_FIELDS.map((f) => [f, z.string().default('')])) as FactShape)),
  rows: z.array(draftRow).max(RUBRIC_MAX * 2),
  typed: z.array(z.string()),
  // A draft kept before AIV-P1-743 has none.
  skills: z.array(skillTag).default([]),
  industry: z.string().nullable(),
  drafted: z
    .object({
      jobType: z.string(),
      industry: z.object({ key: z.string(), excerpts: z.array(excerpt) }).nullable(),
      leftOutNonSkill: z.boolean(),
      leftOutLine: z.string().nullable(),
      // A draft kept before AIV-P1-484 has none.
      guardNotes: z.array(guardNote).default([]),
      skillsForReview: z.exactOptional(z.number()),
      skillsUnavailable: z.exactOptional(z.literal(true)),
    })
    .nullable(),
  copiedFrom: z.string().nullable(),
});
export type KeptDraft = z.infer<typeof keptDraftSchema>;

/**
 * The description as the Review step shows it (AIV-P1-697, artboard 3.2c): each kept competency drawn from it is numbered in
 * the order the page lists them, and the span it cites is marked with that number. A span found twice is marked where it is
 * first; one overlapping a span already marked is left to the first competency's mark.
 */
export function descriptionMarks(
  description: string,
  rows: readonly Pick<DraftRow, 'id' | 'origin' | 'removed' | 'excerpts'>[],
): { numbers: Record<string, number>; citations: { start: number; end: number; sourceId: string }[] } {
  const numbered = rows.filter((row) => row.origin === 'from_description' && !row.removed);
  const citations: { start: number; end: number; sourceId: string }[] = [];
  for (const row of numbered)
    for (const cited of row.excerpts) {
      const quote = cited.text.slice(cited.start, cited.end);
      const start = quote ? description.indexOf(quote) : -1;
      const end = start + quote.length;
      if (start < 0 || citations.some((c) => c.start < end && start < c.end)) continue;
      citations.push({ start, end, sourceId: row.id });
    }
  return { numbers: Object.fromEntries(numbered.map((row, i) => [row.id, i + 1])), citations };
}

// Words that ask for nothing on their own: a part holding no other word is a joining fragment ("You will", "as well").
const FILLER = new Set(
  (
    'a an and any are as at be both by can do for from has have in is it its job more must need needs of on or our role ' +
    'should so such than that the their them these they this those to us we well who will with work working you your ' +
    'ability experience knowledge proficiency required skills strong'
  ).split(' '),
);
// "a plus" is no joining word.
const SEPARATOR = /[;()]|,(?!\d)|\s(?:and|or|&|\/|(?<!\ba )plus|with)\s/gi;

const sayingWords = (part: string) =>
  (part.match(/[\p{L}\p{N}][\p{L}\p{N}+#./-]*/gu) ?? [])
    .map((word) => word.replace(/[./-]+$/, ''))
    .filter((word) => word && !FILLER.has(word.toLowerCase()));
const saying = (part: string) => sayingWords(part).map((word) => word.toLowerCase());

/** The part of a line as it is listed, or null for a fragment: it needs two words that say something, or one name (SQL). */
function meaningful(part: string): string | null {
  const said = sayingWords(part);
  return said.length > 1 || said.some((word) => /[\p{Lu}\p{N}]/u.test(word))
    ? part.replace(/[\s.!?]+$/, '').trim()
    : null;
}

/** What a line or a competency's name asks for: "Arabic" of "Arabic language skills". */
const needOf = (part: string) =>
  saying(part)
    .filter((word) => !/^(?:languages?|skills?)$/.test(word))
    .join(' ');

/**
 * What of the description nothing accounts for, line by line (AIV-P1-781): a line no kept competency cites and nothing left
 * out, whole; of a line used in part, its listed items that are not ("SQL, clear written English" of "Python, SQL and
 * clear written English."). A heading alone ("Requirements:") asks for nothing and is not one.
 * shortcut: a line used in part is cut at commas, brackets and joining words ("and", "plus", "with"), and a lone lower-case word ("testing") is
 * taken for a fragment; read the grammar if recruiters miss one.
 */
export function unusedLines(
  description: string,
  used: readonly { start: number; end: number }[],
  names: readonly string[] = [],
): { line: string; start: number }[] {
  // A description often says one need twice and a competency cites one of the two: words that say just what a competency is
  // named are used (AIV-P1-800). "Management" is not "Stakeholder management".
  const named = new Set(names.map(needOf));
  const isNamed = (start: number, end: number) => {
    const need = needOf(description.slice(start, end));
    return need !== '' && named.has(need);
  };
  const taken = (start: number, end: number) => used.some((u) => u.start < end && start < u.end) || isNamed(start, end);
  return [...sentences.segment(description)].flatMap(({ segment, index }) => {
    const line = segment.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim();
    if (!line || line.endsWith(':')) return [];
    if (!taken(index, index + segment.trimEnd().length)) return [{ line, start: index }];
    const left: string[] = [];
    let from = 0;
    for (const to of [...segment.matchAll(SEPARATOR), null]) {
      const end = to?.index ?? segment.length;
      const part = taken(index + from, index + end) ? null : meaningful(segment.slice(from, end));
      if (part) left.push(part);
      from = end + (to?.[0].length ?? 0);
    }
    return left.length ? [{ line: left.join(', '), start: index }] : [];
  });
}

/**
 * The summary strip and the "Missing skills" tab (AIV-P1-698), over the kept competencies in the order the page lists
 * them: counts, the skills under them (each name once; `forReview` those the catalogue lacks) and one weight block each.
 * A suggested skill that was not picked is not a skill of the competency.
 */
export function summaryOf(rows: readonly DraftRow[], tags: readonly SkillTag[]) {
  const kept = rows.filter((row) => !row.removed);
  const picked = tags.filter((tag) => !tag.suggested && kept.some((row) => row.id === tag.rowId));
  const names = (list: readonly SkillTag[]) => new Set(list.map((tag) => nameKey(tag.name))).size;
  const desirable = kept.filter((row) => row.type === 'desirable').length;
  return {
    mandatory: kept.length - desirable,
    desirable,
    skills: names(picked),
    forReview: names(picked.filter((tag) => tag.key === null)),
    /** The ids of the kept competencies with no skill. */
    missing: kept.filter((row) => !picked.some((tag) => tag.rowId === row.id)).map((row) => row.id),
    blocks: kept.map(({ id, name, weightPercent, type }) => ({
      id,
      name,
      weight: weightPercent,
      desirable: type === 'desirable',
    })),
  };
}
