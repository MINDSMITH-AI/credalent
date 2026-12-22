import { createHash } from 'node:crypto';
import { enqueue } from '@credalent/db/outbox';
import { RepositoryReadRequestedV1 } from '../contracts/index.ts';
import { proofsFor } from './githubProofStore.ts';
import type { Tx } from '@credalent/db/client';
import { uuidv7 } from '@credalent/db/uuidv7';
import { and, asc, desc, eq, inArray, lt, ne, isNull, sql } from 'drizzle-orm';
import type { RepositoryReadStore } from '../application/repositoryRead.ts';
import { measuredLogin, parseRepositoryUrl, type RepositoryReadStatus } from '../domain/repository.ts';
import { SKILL_SIGNALS_VERSION, type SkillSignal } from '../domain/skill-signals/classify.ts';
import {
  sourceNote,
  item,
  githubProof,
  githubProofState,
  request,
  outbox,
  mergedPullRequest,
  repositoryRead,
  repositorySkillGrade,
  repositorySkillSignal,
  source,
} from './schema.ts';

/** Repository reads over a workspace-scoped transaction: the workspace filter here, row-level security below it. */
export function repositoryReadStore(tx: Tx): RepositoryReadStore {
  async function replaceSignals(workspaceId: string, sourceId: string, signals: SkillSignal[]) {
    await tx
      .delete(repositorySkillSignal)
      .where(and(eq(repositorySkillSignal.workspaceId, workspaceId), eq(repositorySkillSignal.sourceId, sourceId)));
    if (signals.length)
      await tx
        .insert(repositorySkillSignal)
        .values(signals.map((signal, position) => ({ ...signal, workspaceId, sourceId, position })));
  }

  return {
    async insertOrGet(src, read) {
      await tx.insert(source).values(src);
      // ON CONFLICT waits for a concurrent insert of the same candidate and URL, so two requests at once keep one read.
      const [inserted] = await tx
        .insert(repositoryRead)
        .values(read)
        .onConflictDoNothing({ target: [repositoryRead.workspaceId, repositoryRead.candidateId, repositoryRead.url] })
        .returning({ sourceId: repositoryRead.sourceId });
      if (inserted) return null;
      await tx.delete(source).where(and(eq(source.workspaceId, src.workspaceId), eq(source.id, src.id)));
      const [existing] = await tx
        .select({ sourceId: repositoryRead.sourceId })
        .from(repositoryRead)
        .where(
          and(
            eq(repositoryRead.workspaceId, read.workspaceId),
            eq(repositoryRead.candidateId, read.candidateId),
            eq(repositoryRead.url, read.url),
          ),
        );
      if (!existing) throw new Error('repository read conflict but no read for this candidate and URL');
      return existing.sourceId;
    },
    async find(workspaceId, sourceId) {
      const [row] = await tx
        .select({ read: repositoryRead, source })
        .from(repositoryRead)
        .innerJoin(
          source,
          and(eq(source.workspaceId, repositoryRead.workspaceId), eq(source.id, repositoryRead.sourceId)),
        )
        .where(and(eq(repositoryRead.workspaceId, workspaceId), eq(repositoryRead.sourceId, sourceId)));
      return row ?? null;
    },
    async listForCandidates(workspaceId, candidateIds) {
      if (candidateIds.length === 0) return [];
      return tx
        .select({ read: repositoryRead, source })
        .from(repositoryRead)
        .innerJoin(
          source,
          and(eq(source.workspaceId, repositoryRead.workspaceId), eq(source.id, repositoryRead.sourceId)),
        )
        .where(and(eq(repositoryRead.workspaceId, workspaceId), inArray(repositoryRead.candidateId, [...candidateIds])))
        .orderBy(asc(source.createdAt), asc(repositoryRead.sourceId));
    },
    async lockForCandidate(workspaceId, candidateId) {
      return tx
        .select({ read: repositoryRead, source })
        .from(repositoryRead)
        .innerJoin(
          source,
          and(eq(source.workspaceId, repositoryRead.workspaceId), eq(source.id, repositoryRead.sourceId)),
        )
        .where(
          and(
            eq(repositoryRead.workspaceId, workspaceId),
            eq(repositoryRead.candidateId, candidateId),
            ne(repositoryRead.status, 'pending'),
          ),
        )
        .orderBy(asc(repositoryRead.sourceId))
        .for('update');
    },
    async finish(read, checkedAt, checkMethod, from, signals, matchedLogin) {
      const { workspaceId, sourceId, githubLogin, ...change } = read;
      const updated = await tx
        .update(repositoryRead)
        .set({
          ...change,
          ...(matchedLogin && { githubLogin: matchedLogin, loginFromProof: true }),
          readerAppUnavailable: false,
        })
        .where(
          and(
            eq(repositoryRead.workspaceId, workspaceId),
            eq(repositoryRead.sourceId, sourceId),
            eq(repositoryRead.status, from),
            githubLogin === null ? isNull(repositoryRead.githubLogin) : eq(repositoryRead.githubLogin, githubLogin),
          ),
        )
        .returning({ sourceId: repositoryRead.sourceId });
      if (updated.length === 0) return false;
      await replaceSignals(workspaceId, sourceId, signals);
      await tx
        .update(source)
        .set({ checkedAt, checkMethod })
        .where(and(eq(source.workspaceId, workspaceId), eq(source.id, sourceId)));
      return true;
    },
    async markReaderAppUnavailable(workspaceId, sourceId) {
      await tx
        .update(repositoryRead)
        .set({ readerAppUnavailable: true })
        .where(
          and(
            eq(repositoryRead.workspaceId, workspaceId),
            eq(repositoryRead.sourceId, sourceId),
            eq(repositoryRead.status, 'pending'),
          ),
        );
    },
    listReaderAppUnavailable: (workspaceId, candidateId) =>
      tx
        .select({ sourceId: repositoryRead.sourceId, url: repositoryRead.url })
        .from(repositoryRead)
        .where(
          and(
            eq(repositoryRead.workspaceId, workspaceId),
            eq(repositoryRead.candidateId, candidateId),
            eq(repositoryRead.status, 'pending'),
            eq(repositoryRead.readerAppUnavailable, true),
          ),
        )
        .orderBy(asc(repositoryRead.url)),
    listForCandidate: (workspaceId, candidateId) =>
      tx
        .select({ sourceId: repositoryRead.sourceId, url: repositoryRead.url, status: repositoryRead.status })
        .from(repositoryRead)
        .where(and(eq(repositoryRead.workspaceId, workspaceId), eq(repositoryRead.candidateId, candidateId)))
        .orderBy(asc(repositoryRead.url)),
    async saveSkillSignals(read, signals) {
      const { workspaceId, sourceId, filesInspected, coverageGap, skillSignalsVersion } = read;
      const updated = await tx
        .update(repositoryRead)
        .set({ filesInspected, coverageGap, skillSignalsVersion })
        .where(
          and(
            eq(repositoryRead.workspaceId, workspaceId),
            eq(repositoryRead.sourceId, sourceId),
            eq(repositoryRead.coverageGap, 'rate_limited'),
          ),
        )
        .returning({ sourceId: repositoryRead.sourceId });
      if (updated.length) await replaceSignals(workspaceId, sourceId, signals);
    },
    async skillInputs(workspaceId, candidateId) {
      const reads = await tx
        .select({
          sourceId: repositoryRead.sourceId,
          filesInspected: repositoryRead.filesInspected,
          gap: repositoryRead.coverageGap,
          signalsVersion: repositoryRead.skillSignalsVersion,
        })
        .from(repositoryRead)
        .where(
          and(
            eq(repositoryRead.workspaceId, workspaceId),
            eq(repositoryRead.candidateId, candidateId),
            ne(repositoryRead.status, 'pending'),
          ),
        );
      if (!reads.length) return [];
      const signals = await tx
        .select()
        .from(repositorySkillSignal)
        .where(
          and(
            eq(repositorySkillSignal.workspaceId, workspaceId),
            inArray(
              repositorySkillSignal.sourceId,
              reads.map((r) => r.sourceId),
            ),
          ),
        )
        .orderBy(asc(repositorySkillSignal.position));
      return reads.map((r) => ({
        sourceId: r.sourceId,
        coverage: { filesInspected: r.filesInspected ?? 0, gap: r.gap },
        signalsVersion: r.signalsVersion,
        signals: signals
          .filter((s) => s.sourceId === r.sourceId)
          .map(({ skill, path, kind, weight, detail }) => ({ skill, path, kind, weight, detail })),
      }));
    },
    async outdatedCandidates(workspaceId) {
      const rows = await tx
        .selectDistinct({ candidateId: repositoryRead.candidateId })
        .from(repositoryRead)
        .where(
          and(
            eq(repositoryRead.workspaceId, workspaceId),
            eq(repositoryRead.status, 'read'),
            lt(repositoryRead.skillSignalsVersion, SKILL_SIGNALS_VERSION),
          ),
        )
        .orderBy(asc(repositoryRead.candidateId));
      return rows.map((r) => r.candidateId);
    },
    async replaceGrades(workspaceId, sourceId, rubricVersionId, grades) {
      await tx
        .delete(repositorySkillGrade)
        .where(
          and(
            eq(repositorySkillGrade.workspaceId, workspaceId),
            eq(repositorySkillGrade.sourceId, sourceId),
            eq(repositorySkillGrade.rubricVersionId, rubricVersionId),
          ),
        );
      if (grades.length)
        await tx
          .insert(repositorySkillGrade)
          .values(grades.map((g) => ({ ...g, workspaceId, sourceId, rubricVersionId })));
    },
    async listGrades(workspaceId, candidateId, rubricVersionId) {
      const rows = await tx
        .select({ grade: repositorySkillGrade, filesInspected: repositoryRead.filesInspected })
        .from(repositorySkillGrade)
        .innerJoin(
          repositoryRead,
          and(
            eq(repositoryRead.workspaceId, repositorySkillGrade.workspaceId),
            eq(repositoryRead.sourceId, repositorySkillGrade.sourceId),
          ),
        )
        .where(
          and(
            eq(repositorySkillGrade.workspaceId, workspaceId),
            eq(repositoryRead.candidateId, candidateId),
            eq(repositorySkillGrade.rubricVersionId, rubricVersionId),
          ),
        )
        .orderBy(
          asc(repositorySkillGrade.sourceId),
          asc(repositorySkillGrade.competencyId),
          asc(repositorySkillGrade.skill),
        );
      return rows.map(({ grade: { competencyId, skill, grade, reason, citations, sourceId }, filesInspected }) => ({
        repositorySourceId: sourceId,
        competencyId,
        skill,
        grade,
        reason,
        filesInspected: filesInspected ?? 0,
        citations: citations.map((c) => ({ repositorySourceId: sourceId, ...c })),
      }));
    },
    async insertItems(src, items, pulls, notes) {
      if (notes?.length) await tx.insert(sourceNote).values(notes);
      if (src) await tx.insert(source).values(src);
      if (items.length) await tx.insert(item).values(items);
      if (pulls.length) await tx.insert(mergedPullRequest).values(pulls);
    },
    async knownPullRequests(workspaceId, candidateId) {
      const rows = await tx
        .select({ repository: mergedPullRequest.repository, number: mergedPullRequest.number })
        .from(mergedPullRequest)
        .where(and(eq(mergedPullRequest.workspaceId, workspaceId), eq(mergedPullRequest.candidateId, candidateId)));
      return new Set(rows.map((r) => `${r.repository}#${r.number}`));
    },
    async proofs(workspaceId, candidateIds) {
      if (!candidateIds.length) return [];
      return tx
        .select({ candidateId: githubProof.candidateId, login: githubProof.login, provenAt: githubProof.provenAt })
        .from(githubProof)
        .where(and(eq(githubProof.workspaceId, workspaceId), inArray(githubProof.candidateId, [...candidateIds])))
        .orderBy(desc(githubProof.provenAt));
    },
    async claimPullRequests(workspaceId, candidateId, authorLogin, keys) {
      if (!keys.length) return 0;
      const claimed = await tx
        .update(mergedPullRequest)
        .set({ authorLogin })
        .where(
          and(
            eq(mergedPullRequest.workspaceId, workspaceId),
            eq(mergedPullRequest.candidateId, candidateId),
            isNull(mergedPullRequest.authorLogin),
            inArray(sql`${mergedPullRequest.repository} || '#' || ${mergedPullRequest.number}`, [...keys]),
          ),
        )
        .returning({ number: mergedPullRequest.number });
      return claimed.length;
    },
    async pullRequestOrigins(workspaceId, candidateId) {
      const proofs = await proofsFor(tx, workspaceId, candidateId);
      const reads = await tx
        .select({ login: repositoryRead.githubLogin, url: repositoryRead.url, via: repositoryRead.via })
        .from(repositoryRead)
        .where(and(eq(repositoryRead.workspaceId, workspaceId), eq(repositoryRead.candidateId, candidateId)));
      // Her own logins: those she supplied, and the owner of the GitHub profile her CV links (AIV-P1-183), whose
      // commits a profile read already counts as hers (commitIdentityOf).
      const logins = new Set(
        reads.flatMap((r) => [
          ...(r.login ? [r.login.toLowerCase()] : []),
          ...(r.via === 'cv_profile' ? [parseRepositoryUrl(r.url)?.owner ?? ''] : []),
        ]),
      );
      for (const p of proofs) logins.add(p.login);
      logins.delete('');
      const pulls = await tx
        .select({
          sourceId: item.sourceId,
          repository: mergedPullRequest.repository,
          mergedBy: mergedPullRequest.mergedBy,
          authorLogin: mergedPullRequest.authorLogin,
          selfMerged: mergedPullRequest.selfMerged,
        })
        .from(mergedPullRequest)
        .innerJoin(
          item,
          and(eq(item.workspaceId, mergedPullRequest.workspaceId), eq(item.id, mergedPullRequest.itemId)),
        )
        .where(and(eq(mergedPullRequest.workspaceId, workspaceId), eq(mergedPullRequest.candidateId, candidateId)));
      return { logins: [...logins], proofs, pulls };
    },
  };
}

/**
 * Asks to measure again each read the proof could settle; nothing is written here (`loginToMeasure`). A sign-in as
 * another account cannot claim a CV profile.
 */
export async function onGitHubProof(tx: Tx, workspaceId: string, candidateId: string, login: string, at: Date) {
  const own = and(eq(repositoryRead.workspaceId, workspaceId), eq(repositoryRead.candidateId, candidateId));
  const reads = await tx.select().from(repositoryRead).where(own).orderBy(asc(repositoryRead.sourceId)).for('update');
  for (const read of reads) {
    const account = measuredLogin(read);
    // A fork or an inaccessible repository too: the upstream pull requests are read whatever the link turns out to be.
    if ((account && account !== login) || read.loginMatched) continue;
    await enqueue(tx, outbox, RepositoryReadRequestedV1, {
      workspaceId,
      payload: { candidateId, sourceId: read.sourceId, githubProven: true },
      dedupeKey: `repository-proof:${read.sourceId}:${at.toISOString()}`,
      occurredAt: at,
    });
  }
}

/**
 * The demo seed's stored repository read (AIV-P1-106): the numbers the reader would have stored, written without
 * queueing a read, so nothing reaches GitHub. Attaches to the candidate's repository source of that label, or stores
 * one; a rerun changes nothing. Synthetic only (AGENTS.md 1.1); the seed's `tx` is its workspace transaction.
 */
export async function seedRepositoryRead(
  tx: Tx,
  workspaceId: string,
  read: {
    candidateId: string;
    label: string;
    url: string;
    githubLogin: string | null;
    status: RepositoryReadStatus;
    authored?: number;
    total?: number;
    at: Date;
    proof?: { jobId: string; requestedBy: string; accountId: number };
  },
): Promise<void> {
  const [existing] = await tx
    .select({ id: source.id })
    .from(source)
    .where(
      and(
        eq(source.workspaceId, workspaceId),
        eq(source.candidateId, read.candidateId),
        eq(source.kind, 'repository'),
        eq(source.label, read.label),
        eq(source.synthetic, true),
      ),
    );
  const sourceId = existing?.id ?? uuidv7();
  if (!existing)
    await tx.insert(source).values({
      id: sourceId,
      workspaceId,
      candidateId: read.candidateId,
      kind: 'repository',
      label: read.label,
      url: read.url,
      blobFileId: null,
      capturedAt: read.at,
      checkedAt: null,
      checkMethod: null,
      synthetic: true,
      createdAt: read.at,
      textFingerprint: null,
    });
  const measured = read.status === 'read';
  await tx
    .insert(repositoryRead)
    .values({
      workspaceId,
      sourceId,
      candidateId: read.candidateId,
      url: read.url,
      githubLogin: read.githubLogin,
      loginMatched: measured && !!read.githubLogin && !!read.authored,
      emails: [],
      via: null,
      status: read.status,
      totalCommits: measured ? (read.total ?? 0) : null,
      authoredCommits: measured ? (read.authored ?? 0) : null,
      generatedOnlyCommits: measured ? 0 : null,
      generatedChecked: measured ? 0 : null,
      commitsTruncated: measured ? false : null,
      skillSignalsVersion: SKILL_SIGNALS_VERSION,
    })
    .onConflictDoNothing({ target: [repositoryRead.workspaceId, repositoryRead.candidateId, repositoryRead.url] });
  if (read.proof && read.githubLogin && measured && read.authored) {
    const {
      candidateId,
      githubLogin: login,
      at,
      proof: { jobId, requestedBy, accountId },
    } = read;
    const proofs = await proofsFor(tx, workspaceId, candidateId);
    if (proofs.some((p) => p.login === login)) return;
    const requestId = uuidv7();
    await tx.insert(request).values({
      workspaceId,
      id: requestId,
      candidateId,
      requestedBy,
      jobId,
      loginSourceId: sourceId,
      confirmedLogin: login,
      status: 'closed',
      createdAt: at,
      sentAt: at,
    });
    await tx.insert(githubProofState).values({
      workspaceId,
      requestId,
      stateHash: createHash('sha256').update(uuidv7()).digest('hex'),
      expiresAt: at,
      usedAt: at,
    });
    await tx.insert(githubProof).values({ workspaceId, candidateId, requestId, accountId, login, provenAt: at });
    // Re-seeding an older demo should establish the same proof as a fresh seed.
    await tx
      .update(repositoryRead)
      .set({ loginMatched: true })
      .where(
        and(
          eq(repositoryRead.workspaceId, workspaceId),
          eq(repositoryRead.sourceId, sourceId),
          eq(repositoryRead.githubLogin, login),
        ),
      );
  }
}
