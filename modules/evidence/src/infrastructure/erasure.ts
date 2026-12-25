import { removeOwnersInTx } from '@credalent/ai/search';
import type { Tx } from '@credalent/db';
import type { ErasureParticipant } from '@credalent/db/consumer';
import { and, eq, inArray, isNotNull, or, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { SEARCH_OWNER } from '../application/search.ts';
import {
  codeReading,
  comparison,
  competencyLink,
  cvParse,
  documentRead,
  duplicateFlag,
  evidenceGap,
  githubProof,
  githubProofState,
  item,
  keptRead,
  linkRead,
  mapping,
  mappingFailure,
  mergedPullRequest,
  portalSubmission,
  profileExpansion,
  repositoryRead,
  repositorySkillGrade,
  repositorySkillSignal,
  request,
  requestAnswer,
  requestItem,
  requestQuestionAnswer,
  source,
  sourceNote,
  credential,
} from './schema.ts';

const ids = async (tx: Tx, table: typeof item | typeof source | typeof mapping | typeof request, where: SQL) =>
  (await tx.select({ id: table.id }).from(table).where(where)).map((r) => r.id);

const anyOf = (column: PgColumn, values: string[]) => (values.length ? inArray(column, values) : undefined);

/** The files behind the person's evidence (uploads and request answers), for the files participant (AIV-P1-406). */
export async function personFileIds(tx: Tx, workspaceId: string, personId: string): Promise<string[]> {
  const sources = await tx
    .select({ fileId: source.blobFileId })
    .from(source)
    .where(and(eq(source.workspaceId, workspaceId), eq(source.candidateId, personId), isNotNull(source.blobFileId)));
  const answers = await tx
    .select({ fileId: requestAnswer.fileId })
    .from(requestAnswer)
    .innerJoin(
      request,
      and(eq(request.workspaceId, requestAnswer.workspaceId), eq(request.id, requestAnswer.requestId)),
    )
    .where(
      and(
        eq(requestAnswer.workspaceId, workspaceId),
        eq(request.candidateId, personId),
        isNotNull(requestAnswer.fileId),
      ),
    );
  // The files she gave for the recruiter's questions (AIV-P2-163).
  const questionAnswers = await tx
    .select({ fileId: requestQuestionAnswer.fileId })
    .from(requestQuestionAnswer)
    .innerJoin(
      request,
      and(eq(request.workspaceId, requestQuestionAnswer.workspaceId), eq(request.id, requestQuestionAnswer.requestId)),
    )
    .where(
      and(
        eq(requestQuestionAnswer.workspaceId, workspaceId),
        eq(request.candidateId, personId),
        isNotNull(requestQuestionAnswer.fileId),
      ),
    );
  return [...sources, ...answers, ...questionAnswers].flatMap((r) => (r.fileId ? [r.fileId] : []));
}

/**
 * Evidence's erasure participant (AIV-P1-406): every source, item, mapping, read, request and flag about the person,
 * their items' search vectors (in the same transaction, AIV-P1-405), and any other candidate's row that quotes one of
 * their items. After `files`, whose list comes from these rows.
 */
export const evidenceErasure: ErasureParticipant = {
  name: 'evidence',
  after: ['files'],
  async erase(tx, workspaceId, personId) {
    const inWs = (t: { workspaceId: PgColumn }) => eq(t.workspaceId, workspaceId);
    const items = await ids(tx, item, and(inWs(item), eq(item.candidateId, personId)) as SQL);
    const sources = await ids(tx, source, and(inWs(source), eq(source.candidateId, personId)) as SQL);
    const mappings = await ids(tx, mapping, and(inWs(mapping), eq(mapping.candidateId, personId)) as SQL);
    const counts: Record<string, number> = {};
    const del = async (
      name: string,
      table: Parameters<Tx['delete']>[0] & { workspaceId: PgColumn },
      where: SQL | undefined,
    ) => (counts[name] = (await tx.delete(table).where(where).returning({ workspaceId: table.workspaceId })).length);

    await del(
      'duplicate_flag',
      duplicateFlag,
      and(
        inWs(duplicateFlag),
        or(eq(duplicateFlag.candidateId, personId), eq(duplicateFlag.otherCandidateId, personId)),
      ),
    );
    if (items.length)
      await del('competency_link', competencyLink, and(inWs(competencyLink), inArray(competencyLink.itemId, items)));
    await del(
      'merged_pull_request',
      mergedPullRequest,
      and(inWs(mergedPullRequest), eq(mergedPullRequest.candidateId, personId)),
    );
    if (sources.length) {
      await del(
        'repository_skill_grade',
        repositorySkillGrade,
        and(inWs(repositorySkillGrade), inArray(repositorySkillGrade.sourceId, sources)),
      );
      await del(
        'repository_skill_signal',
        repositorySkillSignal,
        and(inWs(repositorySkillSignal), inArray(repositorySkillSignal.sourceId, sources)),
      );
    }
    for (const [name, table] of [
      ['code_reading', codeReading],
      ['repository_read', repositoryRead],
      ['profile_expansion', profileExpansion],
      ['cv_parse', cvParse],
      ['document_read', documentRead],
      ['link_read', linkRead],
      ['source_note', sourceNote],
      ['mapping_failure', mappingFailure],
      ['kept_read', keptRead],
    ] as const)
      await del(name, table, and(inWs(table), eq(table.candidateId, personId)));
    // A merge can leave their proof on a request that stayed with the other record: its state takes the proof with it.
    await del(
      'github_proof_state',
      githubProofState,
      and(
        inWs(githubProofState),
        inArray(
          githubProofState.requestId,
          tx
            .select({ id: githubProof.requestId })
            .from(githubProof)
            .where(and(inWs(githubProof), eq(githubProof.candidateId, personId))),
        ),
      ),
    );
    // Their requests' items, answers, questions and portal tokens cascade; another candidate's request quoting their item
    // goes too.
    await del('request', request, and(inWs(request), eq(request.candidateId, personId)));
    if (items.length)
      await del('request_item', requestItem, and(inWs(requestItem), inArray(requestItem.itemId, items)));
    await del(
      'comparison',
      comparison,
      and(
        inWs(comparison),
        or(eq(comparison.candidateId, personId), anyOf(comparison.itemId, items), anyOf(comparison.otherItemId, items)),
      ),
    );
    // After the items, by the ids the delete returns: a vector write holding an item (key share) finishes first, and one
    // that starts later finds it gone (AIV-P1-575); an item recorded after `items` was read is covered too.
    const erased = await tx
      .delete(item)
      .where(and(inWs(item), eq(item.candidateId, personId)))
      .returning({ id: item.id });
    counts['item'] = erased.length;
    await removeOwnersInTx(
      tx,
      workspaceId,
      SEARCH_OWNER,
      erased.map((r) => r.id),
    );
    counts['search_owner'] = erased.length;
    if (mappings.length)
      await del('evidence_gap', evidenceGap, and(inWs(evidenceGap), inArray(evidenceGap.mappingId, mappings)));
    await del('mapping', mapping, and(inWs(mapping), eq(mapping.candidateId, personId)));
    await del('credential', credential, and(inWs(credential), eq(credential.candidateId, personId)));
    await del(
      'portal_submission',
      portalSubmission,
      and(inWs(portalSubmission), eq(portalSubmission.candidateId, personId)),
    );
    await del('source', source, and(inWs(source), eq(source.candidateId, personId)));
    return counts;
  },
};
