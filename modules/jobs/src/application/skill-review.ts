import type { NewPlatformEntry } from '@credalent/audit';
import {
  newProposalSchema,
  ProposalError,
  REJECTED_QUIET_DAYS,
  rejectProposalSchema,
  type SkillProposal,
} from '../domain/skill-proposals.ts';
import { findSkillDuplicate, nearestSkills, normaliseAlias, type CatalogueSkill } from '../domain/skills.ts';
import type { SkillReview } from '../contracts/index.ts';

/** One transaction's view of the review queue and the skills it is checked against. */
export type ProposalStore = {
  /** The skills of the latest published version, every state. */
  skills(): Promise<readonly CatalogueSkill[]>;
  pending(): Promise<SkillProposal[]>;
  get(id: string): Promise<SkillProposal | null>;
  /** Inserts the proposals as pending; one whose normalised name already waits is skipped. Returns how many were filed. */
  insertPending(
    rows: readonly (Omit<SkillProposal, 'status' | 'decidedAt' | 'decidedReason' | 'decidedSkill'> & {
      normalisedName: string;
    })[],
  ): Promise<number>;
  /** Normalised names rejected since `since`. */
  rejectedSince(since: Date): Promise<ReadonlySet<string>>;
  /** Rejects a pending proposal; false when it was not pending. */
  reject(id: string, decision: { operatorId: string; at: Date; reason: string }): Promise<boolean>;
  recordPlatform(entry: NewPlatformEntry): Promise<void>;
};

/**
 * The skills review queue (AIV-P1-558). Nothing proposed is a skill: a proposal is a row of its own that only an
 * operator's approval (a live save of the skill) or merge (an alias) turns into catalogue data. The audit entry is the
 * last write of a rejection's transaction.
 */
export function skillReview({
  inTransaction,
  now,
  newId,
}: {
  inTransaction<T>(work: (store: ProposalStore) => Promise<T>): Promise<T>;
  now: () => Date;
  newId: () => string;
}): SkillReview {
  return {
    listPending: () => inTransaction((store) => store.pending()),
    getProposal: (id) => inTransaction((store) => store.get(id)),

    rejectProposal: async (operatorId, raw) => {
      const { id, reason } = rejectProposalSchema.parse(raw);
      return inTransaction(async (store) => {
        if (!(await store.reject(id, { operatorId, at: now(), reason })))
          throw new ProposalError((await store.get(id)) ? 'not_pending' : 'not_found');
        await store.recordPlatform({
          actorId: operatorId,
          action: 'skill_proposal.rejected',
          subject: { type: 'skill_proposal', id },
          note: reason,
          after: { decision: 'rejected' },
        });
      });
    },

    proposeSkills: (proposals) =>
      inTransaction(async (store) => {
        const skills = await store.skills();
        const at = now();
        // shortcut: no per-workspace cap, the table deliberately stores no workspace; upgrade with a hashed workspace counter if one floods the queue.
        const quiet = await store.rejectedSince(new Date(at.getTime() - REJECTED_QUIET_DAYS * 86_400_000));
        const seen = new Set<string>();
        const rows = proposals.flatMap((raw) => {
          // The assistant's output is untrusted: one that does not fit is dropped, never repaired.
          const parsed = newProposalSchema.safeParse(raw);
          if (!parsed.success) return [];
          const { name, categoryGuess, excerpt } = parsed.data;
          const normalisedName = normaliseAlias(name);
          // A name some skill already carries (any state: a retired skill's name is not reused), or one seen twice here.
          if (
            !normalisedName ||
            seen.has(normalisedName) ||
            quiet.has(normalisedName) ||
            findSkillDuplicate(skills, name, null)
          )
            return [];
          seen.add(normalisedName);
          return [
            {
              id: newId(),
              name,
              normalisedName,
              categoryGuess,
              source: 'job_description' as const,
              excerpt,
              nearest: nearestSkills(skills, name),
              proposedAt: at,
            },
          ];
        });
        return rows.length ? store.insertPending(rows) : 0;
      }),
  };
}
