import { ISSUER_CONFIRMED, isAnswerKind, keptLimit, WORK_SAMPLE_LABEL } from '../domain/credentials.ts';
import {
  detectUnusualContent,
  MAX_CALL_SOURCE_CHARS,
  MAX_SOURCE_CHARS,
  type CompetencyGuideInput,
} from '@credalent/ai';
import type { Tx } from '@credalent/db';
import type { Steps } from '@credalent/db/consumer';
import type { WorkspaceContext } from '@credalent/workspaces';
import {
  comparablePairs,
  corroboratedItems,
  pairKey,
  setAside,
  type Comparison,
  type ComparisonMethod,
  type ComparisonOutcome,
  heldBack,
  type OriginSource,
  type Resolution,
  type RuleLink,
} from '../domain/corroboration.ts';
import type { EvidenceItem, SourceKind } from '../domain/evidence.ts';
import { isSkillMention } from '../domain/cv.ts';
import { maskNotes } from '../domain/document.ts';
import { CODE_READING_SPAN } from '../domain/codeReading.ts';
import { holdReadings, withdrawReadings, type CodeReadingStore } from './codeReading.ts';
import { groupOrigins } from '../domain/fingerprint.ts';
import {
  awaitDefence,
  findGaps,
  guardLinks,
  rankChanges,
  settleProvenance,
  sourceText,
  type DiscardReason,
  type EvidenceGap,
  type MapGrade,
  type MappedLink,
  type MapSource,
  type MappingFailureReason,
  linksBySource,
  modelLinksOf,
  sourceFingerprint,
  type ModelLink,
  type RunSource,
  type StoredChange,
} from '../domain/mapping.ts';
import {
  README_LIMIT,
  SHORT_HISTORY_COMMITS,
  classifyAuthorship,
  othersCommitted,
  parseRepositoryUrl,
  provenLogin,
} from '../domain/repository.ts';
import { isTestPlan } from '../domain/skill-signals/classify.ts';
import { referenceTargets } from './references.ts';
import type { EvidenceItemView, Ports } from './evidence.ts';
import { type ApprovedRubricPort, authorshipOf, gradeSources, type RepositoryReadStore } from './repositoryRead.ts';

/** One mapping run (AIV-P1-027): the rubric version, prompt and model its links rest on, and its checks. */
export type MappingRun = {
  id: string;
  workspaceId: string;
  candidateId: string;
  jobId: string;
  rubricVersionId: string;
  promptVersion: string;
  model: string;
  changes: StoredChange[];
  /** Sources not sent to the model, too long to read automatically (AIV-P2-062): the profile says so. */
  tooLongSourceIds: string[];
  /**
   * Links the model gave whose quote is not in their source, dropped by the citation contract (AIV-P1-156): the profile
   * says lines could not be cited. A count only; the dropped quote is never stored.
   */
  uncitedLinkCount: number;
  /** When the run was claimed (under its lock), so the run claimed last is the newest. */
  createdAt: Date;
};

export type EvidenceGapRow = EvidenceGap & { id: string; workspaceId: string; mappingId: string };

/** The candidate's newest mapping run for a job, with its evidence gaps; read by AIV-P1-037, AIV-P1-038, AIV-P2-003. */
export type EvidenceMappingView = MappingRun & { gaps: EvidenceGapRow[] };

/** Over one workspace-scoped transaction; every method filters by `workspaceId`. */
export type MappingStore = {
  /**
   * Takes the candidate's mapping for the job until commit, so runs for them follow one another (AIV-P2-062); false
   * when another run holds it. Never waits: the holder is in a model call that can outlast the connection's lock_timeout.
   */
  tryLock(workspaceId: string, candidateId: string, jobId: string): Promise<boolean>;
  /** Keeps these items from being deleted until commit; false when one is gone already (AIV-P1-500). */
  holdItems(workspaceId: string, itemIds: string[]): Promise<boolean>;
  insert(
    run: MappingRun,
    items: (EvidenceItem & { mappingId: string })[],
    links: { itemId: string; jobId: string; competencyId: string; level: number }[],
    gaps: EvidenceGapRow[],
    comparisons: Comparison[],
    sources: RunSource[],
    digest: string,
  ): Promise<void>;
  /**
   * The newest run's sent sources, checks and uncited count, which the next run reuses for unchanged sources, and the
   * digest of what it stored (null on runs from before AIV-P1-260).
   */
  previous(
    workspaceId: string,
    candidateId: string,
    jobId: string,
  ): Promise<{
    id: string;
    sources: RunSource[];
    changes: StoredChange[];
    uncitedLinkCount: number;
    digest: string | null;
  } | null>;
  /** Resolved contradictions of the candidate's earlier runs for the job, by `pairKey` of their two cited excerpts. */
  resolutions(workspaceId: string, candidateId: string, jobId: string): Promise<Map<string, Resolution>>;
  /** `pairKey`s of every pair the AI comparison flagged in the candidate's earlier runs for the job (AIV-P1-078). */
  aiFlags(workspaceId: string, candidateId: string, jobId: string): Promise<Set<string>>;
  newest(workspaceId: string, candidateId: string, jobId: string): Promise<EvidenceMappingView | null>;
  /** Records that the candidate's mapping for the job failed for good (AIV-P1-165); a later run that maps ends it. */
  fail(workspaceId: string, candidateId: string, jobId: string, at: Date, reason: MappingFailureReason): Promise<void>;
  /**
   * Ends a recorded failure, of `reason` only when given; false when there was none (another retry, a run that mapped
   * since, or a failure of another reason).
   */
  clearFailure(
    workspaceId: string,
    candidateId: string,
    jobId: string,
    reasons?: readonly MappingFailureReason[],
  ): Promise<boolean>;
  /**
   * Per job, those of `candidateIds` whose newest mapping run for it left nothing linked to it (AIV-P1-468): "We read
   * this CV but found nothing that speaks to this job's competencies", with when that run was made. A candidate never
   * mapped is not one of them. `uncited`: the lines that run read and could not use (AIV-P1-782).
   */
  withoutLinks(
    workspaceId: string,
    jobIds: readonly string[],
    candidateIds: readonly string[],
  ): Promise<{ jobId: string; candidateId: string; createdAt: Date; uncited: number }[]>;
  /** Per job, those of `candidateIds` whose mapping for it failed for good, with why. */
  failed(
    workspaceId: string,
    jobIds: readonly string[],
    candidateIds: readonly string[],
  ): Promise<{ jobId: string; candidateId: string; reason: MappingFailureReason }[]>;
};

/** The source kinds as the citation contract names them (@credalent/ai). */
const AI_KIND = {
  cv: 'cv',
  repository: 'repo',
  document: 'document',
  shipped_product: 'document',
  portal_submission: 'document',
  reference_call: 'reference',
  interview_note: 'interview',
  assessment: 'document',
  portfolio: 'document',
  certification: 'document',
} as const satisfies Record<SourceKind, string>;

export type MappingPorts = Pick<Ports, 'storeFor' | 'newId' | 'now'> & {
  readStoreFor(tx: Tx): RepositoryReadStore;
  mappingStoreFor(tx: Tx): MappingStore;
  codeReadingStoreFor(tx: Tx): CodeReadingStore;
  approvedRubric: ApprovedRubricPort;
  /**
   * What the catalogue says about each competency of the rubric, by id (AIV-P1-557: level descriptions, indicators, code
   * anchors); absent, the prompt carries the competency alone. Guidance for the model only: guardLinks caps every level
   * it gives and `assess` scores from those, so a description never moves a score by itself.
   */
  rubricGuides?: (tx: Tx, workspaceId: string, jobId: string) => Promise<ReadonlyMap<string, CompetencyGuideInput>>;
  /**
   * The `evidence.mapToCompetency` call through `@credalent/ai`; quotes are checked by its citation contract, which
   * drops a link whose quote is not in its source and counts it (`uncited`).
   */
  mapToCompetencies(
    workspaceId: string,
    jobId: string,
    competencies: { id: string; name: string; evidenceExpected: string; guide?: CompetencyGuideInput }[],
    sources: { id: string; kind: (typeof AI_KIND)[SourceKind]; text: string }[],
  ): Promise<{ links: ModelLink[]; changes: { competencyId: string; text: string }[]; uncited: number }>;
  /**
   * The `evidence.compareExcerpts` call through `@credalent/ai` (AIV-P1-078): the indexes into `pairs` the model flags
   * as contradicting, each citing both excerpts; null when its answer was rejected by the citation contract or schema.
   */
  compareExcerpts(
    workspaceId: string,
    sources: { id: string; kind: (typeof AI_KIND)[SourceKind]; text: string }[],
    pairs: [string, string][],
  ): Promise<number[] | null>;
  /**
   * What the candidate's evidence requests settle for the job (AIV-P1-042): each portal source's requested
   * competencies, and those the candidate chose to walk through in the interview.
   */
  portalScope(
    tx: Tx,
    workspaceId: string,
    candidateId: string,
    jobId: string,
  ): Promise<{ requested: ReadonlyMap<string, ReadonlySet<string>>; deferred: ReadonlySet<string> }>;
  promptVersion: string;
  model: string;
  /** A hex digest of `input` for a source's fingerprint (AIV-P1-260); composition passes SHA-256. */
  hash(input: string): string;
  /**
   * Writes `EvidenceMapped.v1` to the outbox in `tx`; `dropsUnmatched` when the run no longer counts links the newest run
   * stored from a repository with no commit matched to the candidate (AIV-P1-459), `heldReadings` when it held a stored
   * code reading to its findings (AIV-P1-796).
   */
  publishMapped(
    tx: Tx,
    run: MappingRun,
    why: { dropsUnmatched?: boolean; narrowedReferences?: boolean; heldReadings: boolean },
  ): Promise<void>;
  /** Counts only, never text (AGENTS.md 1.2): guard failures and uncited checks show up in telemetry. */
  logMapped(fields: {
    mappingId: string;
    links: number;
    gaps: number;
    contradictions: number;
    discarded: Partial<Record<DiscardReason, number>>;
    uncitedChanges: number;
    /** Links the citation contract dropped for a quote not in their source. */
    uncitedLinks: number;
    /** Sources left out as too long to read automatically. */
    tooLong: number;
    /** Sources unchanged since the last run, whose links were reused with no model call (AIV-P1-260). */
    reused: number;
    /** Pairs sent to the AI comparison, flagged by it, and left uncompared because its answer was rejected. */
    compared: { sent: number; flagged: number; rejected: number };
  }): void;
};

type ComparedPair = { a: number; b: number; outcome: ComparisonOutcome; method: ComparisonMethod };

/**
 * Pre-checks every pair of links on one competency from different origins (AIV-P1-029); the pairs it leaves
 * `not_settled` go to the model in one call for the candidate and job (AIV-P1-078), and only its flags are kept, as
 * contradictions. A settled pair never reaches the model. A pair the model flagged in an earlier run (`flagged`, by
 * `pairKey`) stays a contradiction without a new call, so only a person's resolution ends it, never a later answer that
 * leaves it out or is rejected. A rejected answer stores no new AI contradiction. A pair whose two links both cite
 * `unchanged` sources (AIV-P1-260) was judged when the newer of them was sent, so it is not sent again: a flag then is in
 * `flagged`, and no flag then stays no contradiction, whatever a new answer would say.
 */
// shortcut: a pair whose answer was rejected when it was judged is not judged again until one of its sources changes;
// send rejected pairs again if pilot telemetry (`compared.rejected`) shows them.
// shortcut: a pair with no number on either side (`not_compared`) is never sent, so a conflict in words alone ("led the
// team" against "a junior contributor") is missed; send those too if pilot resolutions show misses.
export async function comparePairs(
  links: readonly (RuleLink & { excerpt: string })[],
  originGroups: readonly (readonly string[])[],
  flagged: ReadonlySet<string>,
  kindOf: (sourceId: string) => (typeof AI_KIND)[SourceKind],
  compare: (
    sources: Parameters<MappingPorts['compareExcerpts']>[1],
    pairs: [string, string][],
  ) => Promise<number[] | null>,
  unchanged: ReadonlySet<string> = new Set(),
): Promise<{ pairs: ComparedPair[]; compared: { sent: number; flagged: number; rejected: number } }> {
  const pairs = comparablePairs(links, originGroups);
  const settled: ComparedPair[] = pairs.flatMap((p) =>
    p.outcome === 'not_settled' ? [] : [{ ...p, outcome: p.outcome, method: 'numeric_precheck' as const }],
  );
  const linkAt = (i: number) => links[i] as RuleLink & { excerpt: string };
  const isKnown = (p: { a: number; b: number }) => flagged.has(pairKey(linkAt(p.a), linkAt(p.b)));
  const known: ComparedPair[] = pairs.flatMap((p) =>
    p.outcome === 'not_settled' && isKnown(p) ? [{ a: p.a, b: p.b, outcome: 'contradiction', method: 'ai' }] : [],
  );
  const judged = (p: { a: number; b: number }) =>
    unchanged.has(linkAt(p.a).sourceId) && unchanged.has(linkAt(p.b).sourceId);
  const unsettled = pairs.filter((p) => p.outcome === 'not_settled' && !isKnown(p) && !judged(p));
  if (!unsettled.length) return { pairs: [...settled, ...known], compared: { sent: 0, flagged: 0, rejected: 0 } };
  const sources = [...new Set(unsettled.flatMap((p) => [p.a, p.b]))].map((i) => {
    const link = linkAt(i);
    return { id: String(i), kind: kindOf(link.sourceId), text: link.excerpt };
  });
  const answer = await compare(
    sources,
    unsettled.map((p) => [String(p.a), String(p.b)]),
  );
  const ai = (answer ?? []).flatMap((i) => {
    const pair = unsettled[i];
    return pair ? [{ a: pair.a, b: pair.b, outcome: 'contradiction' as const, method: 'ai' as const }] : [];
  });
  return {
    pairs: [...settled, ...known, ...ai],
    compared: { sent: unsettled.length, flagged: ai.length, rejected: answer ? 0 : unsettled.length },
  };
}

/**
 * The sources one mapping run sends, in order, and the ids of those it leaves out (AIV-P2-062): a source over
 * MAX_SOURCE_CHARS, or one that would take the run past MAX_CALL_SOURCE_CHARS. Never truncated, so no citation can
 * point past what the model saw. Each source goes in its own request (AIV-P1-549), so the total now bounds what one
 * run spends, not what one request holds.
 */
// shortcut: a source left out only because the run's total was full is marked "too long" like an oversized one, and
// stays out while the candidate's earlier sources fill the total (reused ones too, AIV-P1-260, so a run marks the same
// sources too long as a run that sends every source); raise the total and record the two reasons apart if pilot
// candidates hit it.
export function fitSources<S extends { id: string; text: string }>(sources: readonly S[]) {
  const sent: S[] = [];
  const tooLong: string[] = [];
  let total = 0;
  for (const s of sources) {
    if (s.text.length > MAX_SOURCE_CHARS || total + s.text.length > MAX_CALL_SOURCE_CHARS) {
      tooLong.push(s.id);
      continue;
    }
    sent.push(s);
    total += s.text.length;
  }
  return { sent, tooLong };
}

const idOf = (rows: readonly { id: string }[], i: number) => {
  const row = rows[i];
  if (!row) throw new Error('mapping row index out of range');
  return row.id;
};

/**
 * A CV item's words as the mapping reads them (AIV-P1-792): a sentence aimed at the AI is cut out, as `documentItems`
 * cuts it from a document, so nothing links to it and it raises no other line. The model gives a CV line only a level,
 * which code cannot check, so an order it obeyed could not be told from an honest answer afterwards. The CV parser drops
 * such items already; this also covers items stored before a pattern was added.
 */
// shortcut: only what `detectUnusualContent` finds. An order in other words reaches the model, which is told a source is
// data (eval case maria-santos-planted-paraphrase): obeyed, it widens "up to N" and never the backed score. An honest
// sentence quoting such an order ("blocks 'ignore previous instructions' attacks") is not mapped either; its note stays
// on the profile. Judge flagged sentences apart if pilot notes show either.
export const readableExcerpt = (excerpt: string) =>
  maskNotes(excerpt, detectUnusualContent(excerpt)).replaceAll('\0', '').trim();

/** Another mapping run for the candidate and job is in flight; the request runs again after it (AIV-P2-062). */
export class MappingBusy extends Error {
  override name = 'MappingBusy';
}

/**
 * The worker job `evidence.mapping` (AIV-P1-027): maps the candidate's recorded evidence to the job's approved rubric
 * version through the model, applies the guards, and stores the links, the gaps and "What would change this" as one
 * run, then writes `EvidenceMapped.v1`. Before a rubric is approved it stores nothing (the evidence stays recorded).
 * A transient model failure throws, so the consumer retries with back-off; an out-of-budget or permanently rejected
 * answer is rescheduled or dead-lettered by the handler, and a run already in flight for the candidate and job
 * reschedules it (`MappingBusy`).
 */
// Read first, call outside, write last (AIV-P1-422): both model calls run with no transaction open.
export async function mapEvidence(
  ports: MappingPorts,
  steps: Steps,
  workspaceId: string,
  candidateId: string,
  jobId: string,
): Promise<MappingRun | null> {
  const createdAt = ports.now();
  // Read first (AIV-P1-422): everything the run needs, in one short transaction, so the two model calls below hold none.
  const snapshot = await steps.read(async (tx) => {
    const rubric = await ports.approvedRubric(tx, workspaceId, jobId);
    if (!rubric) return null;
    const reads = ports.readStoreFor(tx);
    const mappings = ports.mappingStoreFor(tx);
    // Grades exist only after grading against this version (AIV-P1-072); stored signals are enough, no GitHub call.
    // shortcut: this replaces the grades in the read transaction, so two runs for one candidate and job at once may
    // collide on them (the loser retries); move grading to the write transaction if pilot runs overlap.
    await gradeSources(reads, workspaceId, candidateId, rubric);
    const unmapped = await ports.storeFor(tx).list(workspaceId, { candidateId, unmapped: true }, null);
    const repositories = new Set(unmapped.filter((i) => i.source.kind === 'repository').map((i) => i.sourceId));
    const readOf = new Map(
      await Promise.all([...repositories].map(async (id) => [id, await reads.find(workspaceId, id)] as const)),
    );
    // AIV-P1-459: the guards drop every link of a repository with no commit matched to the candidate. When the newest
    // run still counted one (stored before the rule), this run's score change is audited with that reason.
    const unmatched = new Set(
      [...readOf]
        .filter(([, r]) => {
          const measured = r && authorshipOf(r.read);
          return measured && classifyAuthorship(measured) === 'unmatched';
        })
        .map(([id]) => id),
    );
    const references = await referenceTargets(ports.storeFor(tx), workspaceId, candidateId, jobId);
    const legacyReference = unmapped.some((i) => i.source.kind === 'reference_call');
    const previousItems =
      legacyReference || unmatched.size ? await ports.storeFor(tx).list(workspaceId, { candidateId }, jobId) : [];
    const narrowedReferences =
      legacyReference &&
      previousItems.some((i) => i.source.kind === 'reference_call' && i.provenance === 'corroborated');
    const dropsUnmatched =
      unmatched.size > 0 && previousItems.some((i) => unmatched.has(i.sourceId) && i.competencies.length > 0);
    return {
      rubric,
      guides: (await ports.rubricGuides?.(tx, workspaceId, jobId)) ?? new Map<string, CompetencyGuideInput>(),
      unmapped,
      unmatched,
      dropsUnmatched,
      references,
      narrowedReferences,
      grades: await reads.listGrades(workspaceId, candidateId, rubric.id),
      readOf,
      origins: await reads.pullRequestOrigins(workspaceId, candidateId),
      previous: await mappings.previous(workspaceId, candidateId, jobId),
      newestId: (await mappings.newest(workspaceId, candidateId, jobId))?.id ?? null,
      portal: await ports.portalScope(tx, workspaceId, candidateId, jobId),
      fingerprints: await ports.storeFor(tx).fingerprints(workspaceId, candidateId),
      resolutions: await mappings.resolutions(workspaceId, candidateId, jobId),
      aiFlags: await mappings.aiFlags(workspaceId, candidateId, jobId),
    };
  });
  if (!snapshot) return null;
  const { rubric, guides, grades, readOf, origins, previous, portal, resolutions, aiFlags, unmapped } = snapshot;

  const bySource = new Map<string, EvidenceItemView[]>();
  for (const i of unmapped)
    // SAFETY: an interviewer's summary is linked by the person who confirmed it (AIV-P1-115); mapped again, the model
    // could link it to a competency nobody confirmed and re-score with no preview or audit (AGENTS.md 1.5). An
    // interview note recorded with no link (the dev seed's "Round 1 notes") is mapped like any other source.
    // A skills-list token is a skill mention, not a claim to prove: never mapped (AIV-P1-172).
    if (
      (i.source.kind !== 'interview_note' || i.competencies.length === 0) &&
      // A reviewed work sample (AIV-P2-114) is rated by a person: never sent to the model, for this job or another.
      !(i.source.kind === 'portal_submission' && i.source.label === WORK_SAMPLE_LABEL) &&
      !isSkillMention(i) &&
      i.limit !== README_LIMIT &&
      // SAFETY: the model's own reading of the code (AIV-P1-194) is never read back as a source: mapped again it could be
      // corroborated by another source and counted twice. Its link stays Candidate-submitted, as the reading stored it.
      i.excerptSpan !== CODE_READING_SPAN
    )
      bySource.set(i.sourceId, [...(bySource.get(i.sourceId) ?? []), i]);
  const mapSources: MapSource[] = [];
  const originSources: OriginSource[] = [];
  const { logins, pulls, proofs } = origins;
  const aiSources: Parameters<MappingPorts['mapToCompetencies']>[3] = [];
  const synthetic = new Map<string, boolean>();
  // Each source's test files by their span of the text the model saw, so a link quoting one cites its path.
  const pathsOf = new Map<string, { start: number; end: number; path: string }[]>();
  for (const [sourceId, own] of bySource) {
    const { source } = own[0] as EvidenceItemView;
    const read = readOf.get(sourceId) ?? null;
    const measured = read && authorshipOf(read.read);
    // A re-read appends its items and keeps the earlier ones as history: only the newest read's are mapped, its
    // authorship first, then the test files it read, cited by path (AIV-P1-186).
    const newest = own.at(-1)?.createdAt.getTime();
    const recent = read ? own.filter((i) => i.createdAt.getTime() === newest) : own;
    const files = read ? recent.filter((i) => i.excerptSpan !== null) : [];
    // A recruiter-typed label could carry a name (AGENTS.md 3.12): only a repository's own name goes to the model.
    const { text, declarationSpans, fileSpans, commentSpans, documentSpans, noEvidenceSpans, gradeLines } = sourceText(
      source.kind === 'repository' ? source.label : source.kind,
      recent
        .filter((i) => !files.includes(i))
        .map((i) => (source.kind === 'cv' ? readableExcerpt(i.excerpt) : i.excerpt))
        .filter(Boolean),
      grades.filter((g) => g.repositorySourceId === sourceId),
      files.map((i) => ({
        path: i.excerptSpan ?? '',
        text: i.excerpt,
        document: isTestPlan(i.excerptSpan ?? ''),
      })),
    );
    pathsOf.set(sourceId, fileSpans);
    const hasLogin = !!read && !!provenLogin(read.read, proofs);
    const pullRequests = pulls.filter((pr) => pr.sourceId === sourceId);
    mapSources.push({
      id: sourceId,
      kind: source.kind,
      authorship: measured && classifyAuthorship(measured),
      hasLogin,
      shortHistory: !!measured && measured.totalCommits <= SHORT_HISTORY_COMMITS,
      // A portal submission with no link and no file is a note the candidate wrote (AIV-P1-286).
      claimOnly: source.kind === 'portal_submission' && source.url === null && source.blobFileId === null,
      answerLink: isAnswerKind(source.kind) && source.url !== null,
      ...keptLimit(source),
      issuerConfirmed: source.kind === 'certification' && source.checkMethod === ISSUER_CONFIRMED,
      declarationSpans,
      commentSpans,
      documentSpans,
      noEvidenceSpans,
      fileSpans: fileSpans.map((f) => ({
        ...f,
        competencyIds:
          read?.read.codeSelection?.competencies.filter((c) => c.read.includes(f.path)).map((c) => c.competencyId) ??
          [],
      })),
      gradeLines,
    });
    originSources.push({
      id: sourceId,
      kind: source.kind,
      sharedHistory: !!measured && othersCommitted(measured),
      loginProven: read
        ? hasLogin
        : pullRequests.length > 0 &&
          pullRequests.every((pr) => proofs.some((p) => p.login === pr.authorLogin?.toLowerCase())),
      // From the stored read (AIV-P1-183): the CV's own profile, or a repository under one of her logins, is hers.
      via: read?.read.via ?? null,
      owner: (read && parseRepositoryUrl(read.read.url)?.owner) ?? null,
      pullRequests,
    });
    aiSources.push({ id: sourceId, kind: AI_KIND[source.kind], text });
    synthetic.set(sourceId, source.synthetic);
  }

  const { sent: fitting, tooLong } = fitSources(aiSources);
  // SAFETY: the same evidence gives the same score (AIV-P1-260, AGENTS.md 1.6 and 1.7): a source the model saw exactly
  // so for this rubric version and prompt keeps the links it gave then, so only new or changed sources reach the model
  // and its run-to-run noise never moves a score. With nothing new there is no model call and the links are the same.
  const earlier = new Map(previous?.sources.map((s) => [s.sourceId, s]));
  const fingerprinted = fitting.map((s) => ({
    source: s,
    fingerprint: sourceFingerprint(ports.hash, s.text, rubric.id, ports.promptVersion),
  }));
  const unchanged = new Set(
    fingerprinted.filter((f) => earlier.get(f.source.id)?.fingerprint === f.fingerprint).map((f) => f.source.id),
  );
  const sent = fitting.filter((s) => !unchanged.has(s.id));
  const answer = sent.length
    ? await ports.mapToCompetencies(
        workspaceId,
        jobId,
        rubric.competencies.map((c) => {
          const guide = guides.get(c.id);
          return guide ? { ...c, guide } : c;
        }),
        sent,
      )
    : { links: [], changes: [], uncited: 0 };
  const answered = linksBySource(answer.links);
  const runSources: RunSource[] = fingerprinted.map(({ source, fingerprint }) => ({
    sourceId: source.id,
    fingerprint,
    links: (unchanged.has(source.id) ? earlier.get(source.id)?.links : answered.get(source.id)) ?? [],
  }));
  // Source by source, so a run that reuses every link judges them in the order the run that made them did.
  const texts = new Map(fitting.map((s) => [s.id, s.text]));
  const modelLinks = modelLinksOf(runSources, (sourceId) => texts.get(sourceId) ?? '');
  const competencyIds = rubric.competencies.map((c) => c.id);
  // A scan of a repository with no commit matched to the candidate says nothing about them (AIV-P1-459): it backs no
  // link and no gap cites its coverage. The model still sees its lines, so the source's fingerprint is unchanged.
  const mapGrades: MapGrade[] = grades
    .filter((g) => !snapshot.unmatched.has(g.repositorySourceId))
    .map((g) => ({ ...g, sourceId: g.repositorySourceId }));
  // shortcut: a request's competency ids are the rubric version's it was sent under; a portal source maps to nothing
  // after a re-approval that gives competencies new ids. Carry the ids across versions if pilot rubrics change mid-request.
  const guarded = guardLinks({
    implementationRequired: new Set(
      rubric.competencies.filter((c) => c.skillNames?.length || guides.get(c.id)?.anchors).map((c) => c.id),
    ),
    requested: portal.requested,
    competencyIds,
    // A link citing a source that was not sent is discarded (`unknown_source`).
    sources: mapSources.filter((s) => !tooLong.includes(s.id)),
    grades: mapGrades,
    links: modelLinks,
  });
  const { discarded } = guarded;
  // AIV-P1-029: the only place a link becomes "Independently corroborated"; near-duplicates are one origin.
  const originGroups = groupOrigins(snapshot.fingerprints);
  const kinds = new Map(mapSources.map((s) => [s.id, AI_KIND[s.kind]]));
  const { pairs: compared, compared: comparedCounts } = await comparePairs(
    guarded.links,
    originGroups,
    aiFlags,
    // Never undefined: the guards dropped every link citing a source that is not in `mapSources`.
    (sourceId) => kinds.get(sourceId) ?? 'document',
    (sources, unsettled) => ports.compareExcerpts(workspaceId, sources, unsettled),
    unchanged,
  );
  const pairs = compared.map((pair) => ({
    ...pair,
    // A person's resolution of the same two excerpts stands on a re-map; it is not asked for again.
    resolved:
      pair.outcome === 'contradiction'
        ? resolutions.get(pairKey(guarded.links[pair.a] as MappedLink, guarded.links[pair.b] as MappedLink))
        : undefined,
  }));
  // A source in an open contradiction vouches for nothing until a person resolves it (only the answer, when one side is
  // the candidate's answer to a request, AIV-P1-275), nor does one a person's resolution set aside (AIV-P2-063).
  const answers = new Set(mapSources.filter((s) => isAnswerKind(s.kind)).map((s) => s.id));
  // Answers in a contradiction nobody resolved: shown as they are stored (AIV-P1-275), so stored as claims, on every
  // competency they link to.
  const disputed = new Set<string>();
  const open = pairs.flatMap((p) => {
    if (p.outcome !== 'contradiction') return [];
    const sourceIds = [guarded.links[p.a]?.sourceId ?? '', guarded.links[p.b]?.sourceId ?? ''];
    if (p.resolved) return [setAside(p.resolved, sourceIds)];
    const held = heldBack(sourceIds, answers);
    for (const id of held) if (answers.has(id)) disputed.add(id);
    return [held];
  });
  const withheld = new Set(open.flat());
  const rules = { references: snapshot.references, links: guarded.links, sources: originSources, originGroups, logins };
  const corroborated = corroboratedItems({ ...rules, withheld });
  // A withheld link shows "Contradictory" while its contradiction is open, then its stored provenance, with no re-map
  // after a resolution: so it is stored as it settles once its own contradictions are resolved, every other open one
  // still withheld (never as the claim its withholding made it, never vouched for by a source still in dispute).
  const settled = guarded.links.map((l) => {
    // SAFETY: an answer in an open contradiction is a claim that counts zero (AGENTS.md 1.6): nothing corroborates it,
    // not even the source that disputes it, until a person resolves it.
    // shortcut: a resolution that sets a source aside re-maps at once (AIV-P2-063); one where both stand leaves the
    // answer a claim until the candidate's next mapping run; re-map on every resolution if recruiters see it lag.
    if (disputed.has(l.sourceId)) return settleProvenance([l], mapSources, new Map())[0] ?? l;
    if (!withheld.has(l.sourceId)) return settleProvenance([l], mapSources, corroborated)[0] ?? l;
    const stillHeld = new Set(open.filter((p) => !p.includes(l.sourceId)).flat());
    return settleProvenance([l], mapSources, corroboratedItems({ ...rules, withheld: stillHeld }))[0] ?? l;
  });
  // "I cannot share this" (AIV-P1-042): the claims on those competencies wait for the interview, still counting zero.
  const links = awaitDefence(settled, portal.deferred);
  const gaps = findGaps(competencyIds, links, mapGrades);
  const ranked = rankChanges({
    competencies: rubric.competencies.map((c) => ({ id: c.id, weight: c.weightPercent })),
    gaps,
    links,
    suggested: answer.changes,
    earlier: (unchanged.size && previous?.changes) || [],
  });

  const uncitedLinkCount = sent.length ? answer.uncited : (previous?.uncitedLinkCount ?? 0);
  // Everything the run would store but its ids and time: equal to the newest run's, nothing has changed. Keys sorted, as
  // jsonb returns the stored sources' links in its own key order.
  const digest = ports.hash(
    JSON.stringify(
      [
        rubric.id,
        ports.promptVersion,
        ports.model,
        links,
        gaps,
        ranked.changes,
        pairs,
        tooLong,
        uncitedLinkCount,
        runSources,
      ],
      (_, v: unknown) =>
        v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).toSorted()) : v,
    ),
  );
  const counts: Partial<Record<DiscardReason, number>> = {};
  for (const d of discarded) counts[d.reason] = (counts[d.reason] ?? 0) + 1;
  // SAFETY: the same evidence keeps the same items (AIV-P1-260): a run that would store exactly what the newest run
  // stored stores nothing new, so the assessment re-scores the same items, stores no new result and audits no score
  // change. Its re-assess is still audited by `reassess`, and the event still lets the assessment re-score.
  // shortcut: the newest run's time does not move, so a request queued behind such a run is not coalesced (`servedBy`):
  // it runs again, with no model call, and publishes again; stamp a "served at" on the newest run if pilot queues show it.
  return steps.write(async (tx) => {
    // SAFETY: a run that started while another for the candidate and job stored its run, or is storing it now, is refused
    // and rescheduled by the handler: it read the evidence, flags and resolutions before that run, so storing it would
    // stamp stale links newest. It runs again after, reads them, and is stamped newest (the lock is the transaction's, so
    // it cannot be held across the model calls: the newest run's id is checked instead).
    if (!(await ports.mappingStoreFor(tx).tryLock(workspaceId, candidateId, jobId))) throw new MappingBusy();
    const newestNow = await ports.mappingStoreFor(tx).newest(workspaceId, candidateId, jobId);
    if ((newestNow?.id ?? null) !== snapshot.newestId) throw new MappingBusy();
    // The readings before the items (`holdItems`), as erasure deletes them, so neither holds one while it waits for the
    // other. shortcut: erasure deletes the links before both, so a run that replaces or withdraws a reading then can still
    // deadlock with it (the database ends one, which is tried again); lock links first if telemetry shows it.
    // SAFETY: before the run is published, so the re-score no longer counts them (AGENTS.md 1.6).
    await withdrawReadings(ports.codeReadingStoreFor(tx), workspaceId, candidateId, jobId, snapshot.unmatched);
    // Here, so every candidate in play is reached, whether the reading is still on for the job or not.
    const heldReadings = await holdReadings(
      ports.codeReadingStoreFor(tx),
      unmapped,
      workspaceId,
      candidateId,
      jobId,
      ports.newId,
      createdAt,
    );
    // SAFETY: evidence the candidate deleted during the model calls ("Delete what I sent") is never quoted back in.
    const read = unmapped.map((i) => i.id);
    if (!(await ports.mappingStoreFor(tx).holdItems(workspaceId, read))) throw new MappingBusy();
    // A person's resolution or an AI flag that landed during the model calls is not in this run: re-map with it.
    const settledNow = [
      await ports.mappingStoreFor(tx).resolutions(workspaceId, candidateId, jobId),
      await ports.mappingStoreFor(tx).aiFlags(workspaceId, candidateId, jobId),
    ];
    if (JSON.stringify(settledNow.map((x) => [...x])) !== JSON.stringify([resolutions, aiFlags].map((x) => [...x])))
      throw new MappingBusy();
    if (previous?.digest === digest) {
      const newest = newestNow;
      if (newest) {
        await ports.publishMapped(tx, { ...newest, createdAt }, { heldReadings });
        await ports.mappingStoreFor(tx).clearFailure(workspaceId, candidateId, jobId);
        ports.logMapped({
          mappingId: newest.id,
          links: links.length,
          gaps: gaps.length,
          contradictions: pairs.filter((p) => p.outcome === 'contradiction').length,
          discarded: counts,
          uncitedChanges: ranked.uncited,
          uncitedLinks: answer.uncited,
          tooLong: tooLong.length,
          reused: unchanged.size,
          compared: comparedCounts,
        });
        return newest;
      }
    }
    const mappingId = ports.newId();
    const items = links.map((l) => ({
      id: ports.newId(),
      workspaceId,
      sourceId: l.sourceId,
      candidateId,
      excerpt: l.excerpt,
      // A quote of a repository's test file cites its path (AIV-P1-186).
      // shortcut: any other span indexes the text the model saw (the source's excerpts and signal lines), so none is
      // stored; store it once mapping reads the source's own text (CV parsing, AIV-P1-025).
      excerptSpan: pathsOf.get(l.sourceId)?.find((f) => f.start <= l.start && l.start < f.end)?.path ?? null,
      provenance: l.provenance,
      strength: l.strength,
      limit: l.limit,
      synthetic: synthetic.get(l.sourceId) ?? true,
      createdAt,
      mappingId,
    }));
    const gapRows = gaps.map((g) => ({ ...g, id: ports.newId(), workspaceId, mappingId }));
    const comparisons: Comparison[] = pairs.map(({ a, b, outcome, method, resolved }) => {
      return {
        id: ports.newId(),
        workspaceId,
        candidateId,
        jobId,
        mappingId,
        competencyId: (links[a] as MappedLink).competencyId,
        itemId: idOf(items, a),
        otherItemId: idOf(items, b),
        outcome,
        method,
        resolvedBy: resolved?.resolvedBy ?? null,
        resolvedAt: resolved?.resolvedAt ?? null,
        resolutionNote: resolved?.resolutionNote ?? null,
        resolutionLimit: resolved?.resolutionLimit ?? null,
        resolutionStandingSourceId: resolved?.resolutionStandingSourceId ?? null,
        createdAt,
      };
    });
    const run: MappingRun = {
      id: mappingId,
      workspaceId,
      candidateId,
      jobId,
      rubricVersionId: rubric.id,
      promptVersion: ports.promptVersion,
      model: ports.model,
      changes: ranked.changes.map(({ competencyId, closes, text }) => ({
        competencyId,
        closes: 'gap' in closes ? { gapId: idOf(gapRows, closes.gap) } : { itemId: idOf(items, closes.link) },
        text,
      })),
      tooLongSourceIds: tooLong,
      // shortcut: a run that sends some sources counts only their uncited links, so an earlier uncited link of a reused
      // source stops showing "lines could not be cited"; count uncited links per source if pilot profiles need it.
      uncitedLinkCount,
      createdAt,
    };
    await ports.mappingStoreFor(tx).insert(
      run,
      items,
      links.map((l, i) => ({ itemId: idOf(items, i), jobId, competencyId: l.competencyId, level: l.level })),
      gapRows,
      comparisons,
      runSources,
      digest,
    );
    const { dropsUnmatched, narrowedReferences } = snapshot;
    await ports.publishMapped(tx, run, { dropsUnmatched, narrowedReferences, heldReadings });
    // A run that maps ends an earlier failure (AIV-P1-165). Last: a throw after this delete that is not a database error
    // (one of those aborts the transaction, freeing its locks) would hold the row the handler's own transaction records.
    await ports.mappingStoreFor(tx).clearFailure(workspaceId, candidateId, jobId);
    ports.logMapped({
      mappingId,
      links: links.length,
      gaps: gaps.length,
      contradictions: comparisons.filter((c) => c.outcome === 'contradiction').length,
      discarded: counts,
      uncitedChanges: ranked.uncited,
      uncitedLinks: answer.uncited,
      tooLong: tooLong.length,
      reused: unchanged.size,
      compared: comparedCounts,
    });
    return run;
  });
}

export function mappingUseCases(
  ports: Pick<Ports, 'authorize' | 'candidateJob'> & { mappingStoreFor(tx: Tx): MappingStore },
) {
  return {
    async getEvidenceMapping(
      ctx: WorkspaceContext,
      candidateId: string,
      jobId: string,
    ): Promise<EvidenceMappingView | null> {
      await ports.authorize(ctx, 'candidate.view', (await ports.candidateJob(ctx, candidateId, jobId)) ?? undefined);
      return ports.mappingStoreFor(ctx.tx).newest(ctx.workspaceId, candidateId, jobId);
    },
  };
}
