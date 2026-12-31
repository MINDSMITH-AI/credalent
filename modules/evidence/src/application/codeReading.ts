import {
  AiUnavailable,
  BudgetExceeded,
  codeLines,
  ContentFiltered,
  detectUnusualContent,
  InvalidCitation,
  MAX_SOURCE_CHARS,
  readCodeSources,
  SchemaMismatch,
  SourceTooLong,
  redactSources,
  UncitedOutput,
  type Identifiers,
  type CodeReadingAnswer,
  type ReadCodeInput,
} from '@credalent/ai';
import type { Tx } from '@credalent/db';
import type { Steps } from '@credalent/db/consumer';
import type { WorkspaceContext } from '@credalent/workspaces';
import {
  CODE_READING_LIMIT,
  CODE_READING_SPAN,
  excerptAtLevel,
  isSettled,
  linkLevel,
  readingExcerpt,
  readingStrength,
  readmeFirstSection,
  supportedLevel,
  type CodeFinding,
  type CodeReading,
} from '../domain/codeReading.ts';
import type { EvidenceItem } from '../domain/evidence.ts';
import type { EvidenceItemView, Ports } from './evidence.ts';
import { classifyAuthorship, parseRepositoryUrl, citedLinesExcerpt, provenLogin } from '../domain/repository.ts';
import { fitSources } from './mapping.ts';
import {
  authorshipOf,
  GitHubAppUnavailable,
  GitHubRateLimited,
  type GitHubPort,
  type RepositoryRead,
  type RepositoryReadStore,
} from './repositoryRead.ts';

export type CodeReadingStore = {
  /** `lock` holds the rows until commit, so two runs for one candidate and job replace each other's link in turn. */
  list(workspaceId: string, candidateId: string, jobId: string, lock?: boolean): Promise<CodeReading[]>;
  save(reading: CodeReading): Promise<void>;
  remove(reading: CodeReading): Promise<void>;
  /** The reading's evidence item with its one link. */
  insertItem(item: EvidenceItem, link: { jobId: string; competencyId: string; level: number }): Promise<void>;
  /** Takes a replaced reading's link away, so it counts nowhere; its item stays as history. */
  unlink(workspaceId: string, itemId: string): Promise<void>;
};

export type CodeReadingPorts = {
  storeFor(tx: Tx): CodeReadingStore;
  readStoreFor(tx: Tx): RepositoryReadStore;
  github: Pick<GitHubPort, 'fileText'>;
  /** The job's competencies with code anchors; none when a person has not turned the reading on (AIV-P1-194). */
  asks(
    tx: Tx,
    workspaceId: string,
    jobId: string,
  ): Promise<{ id: string; name: string; anchors: ReadCodeInput['competency']['anchors'] }[]>;
  /** The `evidence.readCode` call through `@credalent/ai`, which redacts, charges and checks every citation. */
  read(workspaceId: string, jobId: string, input: ReadCodeInput): Promise<CodeReadingAnswer>;
  /** The candidate's name, emails and phones, cut from every stored excerpt (AGENTS.md 1.9). */
  identifiers: Identifiers | undefined;
  /** Re-scores the candidate for the job once the links changed. */
  requestMapping(tx: Tx, workspaceId: string, candidateId: string, jobId: string): Promise<void>;
  promptVersion: string;
  model: string;
  newId(): string;
  now(): Date;
};

/** The model's answer, or the text it was sent, is at fault: "Code could not be read this time". */
const unreadable = (error: unknown) =>
  error instanceof SchemaMismatch ||
  error instanceof InvalidCitation ||
  error instanceof UncitedOutput ||
  error instanceof ContentFiltered ||
  error instanceof SourceTooLong ||
  // Too large for the task's own cap: the same request is over it again tomorrow.
  (error instanceof AiUnavailable && error.reason === 'over token cap');

/**
 * The worker job `evidence.code-reading` (AIV-P1-194): reads the candidate's own files, chosen when the repository was
 * read (AIV-P1-193), against each anchored competency of a job that asks for it. Read first, call outside, write last
 * (AIV-P1-422). Returns true when the workspace's daily AI budget stopped it, so it is asked again after the reset.
 * `last`: the delivery that dead-letters on a throw, so what is still being read says it could not be.
 */
export async function readCandidateCode(
  ports: CodeReadingPorts,
  steps: Steps,
  workspaceId: string,
  candidateId: string,
  jobId: string,
  last = false,
): Promise<{ budgetSpent: boolean }> {
  const todo = await steps.read(async (tx) => {
    const competencies = await ports.asks(tx, workspaceId, jobId);
    if (!competencies.length) return [];
    const reads = ports.readStoreFor(tx);
    const store = ports.storeFor(tx);
    const proofs = await reads.proofs(workspaceId, [candidateId]);
    const earlier = await store.list(workspaceId, candidateId, jobId);
    const out = [];
    for (const { read, source } of await reads.listForCandidates(workspaceId, [candidateId])) {
      const authorship = read.status === 'read' ? authorshipOf(read) : null;
      const cls = authorship && classifyAuthorship(authorship);
      // Nothing of a repository with no commit matched to the candidate is theirs to judge (AIV-P1-459); a reading made
      // before that was known is withdrawn by the mapping run (`withdrawReadings`), which runs whatever the switch says.
      if (cls === 'unmatched') continue;
      if (!cls || !read.codeSelection) continue;
      const { commitSha, competencies: chosen } = read.codeSelection;
      for (const competency of competencies) {
        const files = chosen.find((c) => c.competencyId === competency.id);
        if (!files) continue;
        const before = earlier.find((r) => r.sourceId === read.sourceId && r.competencyId === competency.id);
        if (before && before.commitSha === commitSha && isSettled(before)) continue;
        const pending: CodeReading = {
          workspaceId,
          candidateId,
          jobId,
          competencyId: competency.id,
          sourceId: read.sourceId,
          status: 'pending',
          commitSha,
          level: null,
          purpose: null,
          language: null,
          findings: [],
          limit: null,
          filesRead: 0,
          filesEligible: files.read.length + files.skipped,
          promptVersion: ports.promptVersion,
          model: ports.model,
          itemId: before?.itemId ?? null,
          updatedAt: ports.now(),
        };
        // Saved now, so the profile says "Reading the code…" while the model is asked. An earlier commit's reading
        // stays shown, with the link it counts, until this one has an answer.
        if (files.read.length && !before?.itemId) await store.save(pending);
        out.push({
          pending,
          competency,
          paths: files.read,
          url: read.url,
          languages: Object.keys(read.languages ?? {}),
          synthetic: source.synthetic,
          strength: readingStrength(cls, !!provenLogin(read, proofs)),
        });
      }
    }
    return out;
  });
  if (!todo.length) return { budgetSpent: false };

  // Each answer is stored as it arrives, in its own transaction, so a later failure never pays for it twice.
  const keep = (reading: CodeReading, synthetic: boolean, strength: EvidenceItem['strength'], name: string) =>
    steps.read(async (tx) => {
      const store = ports.storeFor(tx);
      const before = (await store.list(workspaceId, candidateId, jobId, true)).find(
        (r) => r.sourceId === reading.sourceId && r.competencyId === reading.competencyId,
      )?.itemId;
      // Nothing was read to replace an earlier reading with: it stays shown, and counted.
      if (before && (reading.status === 'budget' || reading.status === 'failed')) return;
      let itemId: string | null = null;
      if (before) await store.unlink(workspaceId, before);
      if (reading.status === 'read' && reading.level !== null) {
        itemId = ports.newId();
        await store.insertItem(
          {
            id: itemId,
            workspaceId,
            sourceId: reading.sourceId,
            candidateId,
            excerpt: readingExcerpt(name, reading.level, reading.findings),
            excerptSpan: CODE_READING_SPAN,
            provenance: 'submitted',
            strength,
            limit: `${reading.limit} ${CODE_READING_LIMIT}`,
            synthetic,
            createdAt: reading.updatedAt,
          },
          { jobId, competencyId: reading.competencyId, level: linkLevel(reading.level, strength) },
        );
      }
      await store.save({ ...reading, itemId });
      if (before || itemId) await ports.requestMapping(tx, workspaceId, candidateId, jobId);
    });
  let budgetSpent = false;
  for (const { pending, competency, paths, url, languages, synthetic, strength } of todo) {
    const done = (change: Partial<CodeReading>) =>
      keep({ ...pending, ...change, updatedAt: ports.now() }, synthetic, strength, competency.name);
    // No eligible file of the candidate's own: a gap, no model call (AIV-P1-193).
    // Eligible files that were not fetched when the repository was read are no statement about the candidate.
    if (!paths.length) {
      await done({ status: pending.filesEligible ? 'failed' : 'not_enough_code' });
      continue;
    }
    if (budgetSpent) {
      await done({ status: 'budget' });
      continue;
    }
    try {
      const repo = parseRepositoryUrl(url);
      const fetched: { id: string; path: string; text: string }[] = [];
      let readme: string | undefined;
      if (repo) {
        for (const path of paths) {
          const text = await ports.github.fileText(repo.owner, repo.name, path, pending.commitSha);
          if (text !== null) fetched.push({ id: path, path, text });
        }
        const about = await ports.github.fileText(repo.owner, repo.name, 'README.md', pending.commitSha);
        if (about) readme = readmeFirstSection(about);
      }
      // Never truncated: a file over the source cap is left out, so no citation points past what the model saw.
      // shortcut: the line numbers add to a file's length, so a file just under the 64 KB selection cap can be left out.
      const files = fitSources(fetched).sent.filter(
        (f) => f.text.length + codeLines(f.text).length * 8 <= MAX_SOURCE_CHARS,
      );
      if (!files.length) {
        await done({ status: 'failed' });
        continue;
      }
      const input = { competency, files, languages, readme };
      const answer = await ports.read(workspaceId, jobId, input);
      if (answer.level === null) {
        await done({ status: 'not_enough_code', filesRead: files.length, purpose: answer.purpose });
        continue;
      }
      const { fileOf } = readCodeSources(input);
      const findings = answer.findings.flatMap(({ anchorLevel, observation, sourceId, startLine, endLine }) => {
        const file = fileOf(sourceId);
        if (!file) return [];
        const cited = codeLines(file.text)
          .slice(startLine - 1, endLine)
          .join('\n');
        // SAFETY: a hiring owner or interviewer reads this excerpt: no name, email or phone in it (AGENTS.md 1.9).
        // Redacted before it is cut to length, so no address is left half in it.
        const redacted = ports.identifiers
          ? (redactSources([{ id: 'excerpt', kind: 'repo', text: cited }], ports.identifiers, false).sources[0]?.text ??
            '')
          : '';
        const excerpt = citedLinesExcerpt(redacted, detectUnusualContent(redacted));
        return [{ anchorLevel, observation, path: file.path, startLine, endLine, excerpt } satisfies CodeFinding];
      });
      await done({
        status: 'read',
        level: supportedLevel(answer.level, findings),
        purpose: answer.purpose,
        language: answer.language,
        limit: answer.limit,
        findings,
        filesRead: files.length,
      });
    } catch (error) {
      // A budget nearly spent caps the call, and an answer over the cap is the budget's fault, not the code's.
      if (
        error instanceof BudgetExceeded ||
        (error instanceof AiUnavailable && error.reason === 'over token cap: budget left')
      ) {
        budgetSpent = true;
        await done({ status: 'budget' });
      } else if (unreadable(error)) await done({ status: 'failed' });
      // GitHub's errors are rescheduled by the handler, on the last delivery too.
      else if (!last || error instanceof GitHubRateLimited || error instanceof GitHubAppUnavailable) throw error;
      // The last delivery of an outage: said as failed, and asked again on the next request.
      else await done({ status: 'failed' });
    }
  }

  return { budgetSpent };
}

/** A reading as the profile shows it: the repository's name and address beside it. */
export type CodeReadingView = Omit<CodeReading, 'workspaceId' | 'candidateId' | 'jobId' | 'updatedAt'> & {
  repository: string;
  /** `https://github.com/<owner>/<repo>`; a cited line opens at `<url>/blob/<commitSha>/<path>`. */
  url: string;
};

/** Lines of the candidate's own file a reading cites (AIV-P2-103), under the evidence item that cites them. */
export type CreditedCode = Pick<CodeReading, 'competencyId' | 'sourceId' | 'commitSha'> &
  Pick<CodeFinding, 'path' | 'startLine' | 'endLine' | 'excerpt'> & {
    itemId: string;
    /** Its place among the item's findings: an item never changes, so the two name these lines. */
    finding: number;
  };

// shortcut: the AI code readings are the only lines of a candidate's file kept (at most 20 a finding, and only on a job
// whose reading is on), so nothing else can be explained; store longer excerpts, which `citedLinesExcerpt` cuts at 4,000
// characters, when interviewers ask for more of a file.
export function creditedCode(readings: readonly CodeReading[], reads: readonly RepositoryRead[]): CreditedCode[] {
  // SAFETY: only a repository with commits matched to the candidate is theirs to explain (AIV-P1-459).
  const credited = new Set(
    reads.flatMap((read) => {
      const authorship = authorshipOf(read);
      return authorship && classifyAuthorship(authorship) !== 'unmatched' ? [read.sourceId] : [];
    }),
  );
  return readings.flatMap(({ status, itemId, competencyId, sourceId, commitSha, findings }) =>
    status === 'read' && itemId && credited.has(sourceId)
      ? findings.flatMap(({ path, startLine, endLine, excerpt }, finding) =>
          // An excerpt that lost a line no longer says which line is which (AIV-P1-191).
          excerpt && excerpt.split('\n').length === endLine - startLine + 1
            ? [{ itemId, finding, competencyId, sourceId, commitSha, path, startLine, endLine, excerpt }]
            : [],
        )
      : [],
  );
}

export function codeReadingUseCases(
  ports: Pick<Ports, 'authorize' | 'candidateJob'> & Pick<CodeReadingPorts, 'storeFor' | 'readStoreFor'>,
) {
  return {
    /** The candidate's readings for the job: summaries and cited lines only, never a whole file (AGENTS.md 1.9). */
    async listCodeReadings(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<CodeReadingView[]> {
      // SAFETY: authorised against the candidate's application to this job: an ungranted member is refused (ADR-005).
      await ports.authorize(ctx, 'candidate.view', (await ports.candidateJob(ctx, candidateId, jobId)) ?? undefined);
      const readings = await ports.storeFor(ctx.tx).list(ctx.workspaceId, candidateId, jobId);
      if (!readings.length) return [];
      const sources = new Map(
        (await ports.readStoreFor(ctx.tx).listForCandidates(ctx.workspaceId, [candidateId])).map((r) => [
          r.read.sourceId,
          { repository: r.source.label, url: r.read.url },
        ]),
      );
      return readings.flatMap(({ workspaceId: _w, candidateId: _c, jobId: _j, updatedAt: _u, ...reading }) => {
        const source = sources.get(reading.sourceId);
        return source ? [{ ...reading, ...source }] : [];
      });
    },

    /** The lines the candidate may be asked to explain (AIV-P2-103): `creditedCode` of their readings for the job. */
    async listCreditedCode(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<CreditedCode[]> {
      // SAFETY: authorised as `listCodeReadings`; the readings and the reads are this candidate's only.
      await ports.authorize(ctx, 'candidate.view', (await ports.candidateJob(ctx, candidateId, jobId)) ?? undefined);
      const readings = await ports.storeFor(ctx.tx).list(ctx.workspaceId, candidateId, jobId);
      if (!readings.length) return [];
      const reads = await ports.readStoreFor(ctx.tx).listForCandidates(ctx.workspaceId, [candidateId]);
      return creditedCode(
        readings,
        reads.map((r) => r.read),
      );
    },
  };
}

/**
 * Withdraws the job's readings of repositories with no commit matched to the candidate any more (AIV-P1-459): their
 * links stop counting and their rows go. The mapping run calls it, so it happens whether the reading is on or off.
 */
export async function withdrawReadings(
  store: CodeReadingStore,
  workspaceId: string,
  candidateId: string,
  jobId: string,
  sourceIds: ReadonlySet<string>,
): Promise<void> {
  if (!sourceIds.size) return;
  for (const reading of await store.list(workspaceId, candidateId, jobId, true)) {
    if (!sourceIds.has(reading.sourceId)) continue;
    if (reading.itemId) await store.unlink(workspaceId, reading.itemId);
    await store.remove(reading);
  }
}

/**
 * Holds the job's readings stored before the anchor rule to it (AIV-P1-796), from their stored findings, with no model
 * call. The item is replaced, never edited, so an earlier result still cites the text it was scored on. `items` are the
 * candidate's own; true when a reading changed.
 */
// shortcut: a level a person set on the reading's link (`linkToCompetency`, which no screen calls) is replaced, as a
// re-read replaces it; keep the person's level once a screen offers it.
export async function holdReadings(
  store: CodeReadingStore,
  items: readonly EvidenceItemView[],
  workspaceId: string,
  candidateId: string,
  jobId: string,
  newId: () => string,
  now: Date,
): Promise<boolean> {
  let changed = false;
  for (const reading of await store.list(workspaceId, candidateId, jobId, true)) {
    // An item stored since `items` were read asked for a mapping run of its own, which holds it.
    const old = items.find((i) => i.id === reading.itemId);
    if (!old || reading.level === null) continue;
    const level = supportedLevel(reading.level, reading.findings);
    if (level === reading.level) continue;
    const { source: _source, competencies: _links, openContradiction: _open, ...item } = old;
    const itemId = newId();
    await store.unlink(workspaceId, old.id);
    await store.insertItem(
      { ...item, id: itemId, excerpt: excerptAtLevel(old.excerpt, level), createdAt: now },
      { jobId, competencyId: reading.competencyId, level: linkLevel(level, old.strength) },
    );
    await store.save({ ...reading, level, itemId, updatedAt: now });
    changed = true;
  }
  return changed;
}
