import { recordFallback } from '@credalent/ai';
import type { Tx } from '@credalent/db';
import { log } from '@credalent/observability';
import type { Action, InWorkspace, JobResource, WorkspaceContext } from '@credalent/workspaces';
import { CODE_READING_SPAN } from '../domain/codeReading.ts';
import { WORK_SAMPLE_LABEL } from '../domain/credentials.ts';
import { isCandidatesWord, type SourceKind } from '../domain/evidence.ts';
import { legacyScanCredit } from '../domain/mapping.ts';
import type { EvidenceItemView, EvidenceStore } from './evidence.ts';
import { candidateAccess, type PeopleInReach } from './reach.ts';
import { PULL_REQUEST_CHECK_METHOD } from './repositoryRead.ts';

/** One piece of work as `evidence.draftInvitation` reads it. */
export type InvitationSource = { itemId: string; kind: 'repo' | 'document'; text: string };
/** One phrase naming a person's work, and the evidence items it cites. */
type InvitationWork = { phrase: string; itemIds: string[] };

/**
 * What an invitation may say about a person's work (AIV-P2-157). `works` is empty when nothing fits, and the caller's
 * fixed message stands; `failed` when the model was unavailable, over budget or rejected, and the caller says so.
 */
export type InvitationDraft = { works: { phrase: string; items: EvidenceItemView[] }[]; failed: boolean };

export type InvitationDraftPorts = {
  storeFor(tx: Tx): Pick<EvidenceStore, 'list' | 'jobBound'>;
  peopleInReach?: PeopleInReach | undefined;
  authorize(ctx: WorkspaceContext, action: Action, resource?: JobResource): Promise<void>;
  /** The jobs a recruiter in a group sees; null for anyone else (ADR-029 point 11). */
  jobsInReach(ctx: WorkspaceContext): Promise<JobResource[] | null>;
  /** Reads the identifiers to redact in `ctx.tx`, then returns the model call, which uses no transaction (AIV-P1-169). */
  draftWorks?: (
    ctx: WorkspaceContext,
    target: { candidateId: string; jobId: string },
  ) => Promise<(sources: InvitationSource[]) => Promise<InvitationWork[]>>;
};

const MAX_SOURCES = 5;
// The person's own work only: never an interview note, a reference call or an assessment result.
const WORK_KINDS: ReadonlySet<SourceKind> = new Set([
  'repository',
  'document',
  'shipped_product',
  'portal_submission',
  'portfolio',
]);

/** How well an item fits the job: the highest level it shows for any of its competencies. */
const fit = (i: EvidenceItemView) => Math.max(0, ...i.competencies.map((c) => c.level));

/** The work of the job's evidence that may be named to the person, best fit first. */
const workToName = (items: readonly EvidenceItemView[]) =>
  items
    .filter(
      (i) =>
        // SAFETY: a claim is never written as work they showed (AGENTS.md 1.6), and no note of ours, of an interviewer or
        // of the model's own code reading reaches the message.
        WORK_KINDS.has(i.source.kind) &&
        !isCandidatesWord(i) &&
        i.provenance !== 'contradictory' &&
        !i.openContradiction &&
        i.excerptSpan !== CODE_READING_SPAN &&
        i.source.label !== WORK_SAMPLE_LABEL &&
        // An earlier skill scan's own grade ("Skill signal Python: STRONG") is a score of ours.
        !legacyScanCredit(i.limit, i.excerpt) &&
        // A merged pull request's source is named after someone else's repository, and names who merged it.
        i.source.checkMethod !== PULL_REQUEST_CHECK_METHOD &&
        fit(i) > 0,
    )
    .toSorted((a, b) => fit(b) - fit(a))
    .slice(0, MAX_SOURCES);

const sourceOf = (item: EvidenceItemView): InvitationSource => ({
  itemId: item.id,
  kind: item.source.kind === 'repository' ? 'repo' : 'document',
  // A person types any other label, which could carry a name (AGENTS.md 3.12), so only a repository's is sent.
  // The excerpt goes whole: cut, half an email or phone could slip past the redaction. The client refuses one too long.
  text: item.source.kind === 'repository' ? `repository ${item.source.label}\n${item.excerpt}` : item.excerpt,
});

export function invitationDraftUseCases({
  storeFor,
  authorize,
  jobsInReach,
  peopleInReach,
  draftWorks,
}: InvitationDraftPorts) {
  const access = candidateAccess({ authorize, peopleInReach, storeFor });
  return {
    async draftInvitation(
      inWorkspace: InWorkspace,
      { candidateId, jobId }: { candidateId: string; jobId: string },
    ): Promise<InvitationDraft> {
      const { workspaceId, items, ask } = await inWorkspace(async (ctx) => {
        // No job is named to the policy: hiring owners and interviewers are refused, as for the invitation itself.
        // SAFETY: a recruiter in a group invites to a job they work on, and only a candidate they see on another of
        // their jobs (ADR-029 point 11): someone invited has no application on this one yet. The work of anyone else
        // reaches neither them nor the model.
        const mine = await jobsInReach(ctx);
        const job = mine?.find((j) => j.jobId === jobId.toLowerCase());
        await authorize(ctx, 'candidate.create', job);
        if (mine) await access.onCandidate(ctx, 'candidate.view', candidateId);
        const hidden = await access.otherJobSources(ctx, [candidateId]);
        const found = workToName(
          (await storeFor(ctx.tx).list(ctx.workspaceId, { candidateId }, jobId)).filter((i) => !hidden.has(i.sourceId)),
        );
        return {
          workspaceId: ctx.workspaceId,
          items: found,
          ask: found.length > 0 && draftWorks ? await draftWorks(ctx, { candidateId, jobId }) : null,
        };
      });
      if (!ask) return { works: [], failed: items.length > 0 };
      try {
        // SAFETY: no transaction is open here: a slow model holds no pooled connection (AIV-P1-169).
        const works = await ask(items.map(sourceOf));
        return {
          works: works.map(({ phrase, itemIds }) => ({ phrase, items: items.filter((i) => itemIds.includes(i.id)) })),
          failed: false,
        };
      } catch (error) {
        log.warn(
          {
            'credalent.ai.task': 'evidence.draftInvitation',
            jobId,
            'error.type': error instanceof Error ? error.name : 'unknown',
          },
          'invitation draft fell back to the fixed message',
        );
        await recordFallback('evidence.draftInvitation', workspaceId, jobId);
        return { works: [], failed: true };
      }
    },
  };
}
