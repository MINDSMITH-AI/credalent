import { createAudit } from '@credalent/audit/composition';
import { createDb } from '@credalent/db/client';
import type { EvidenceContract, FactAsk } from '@credalent/evidence';
import { createEvidence } from '@credalent/evidence/composition';
import { createCandidateJobResolver } from '@credalent/intake/composition';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import type { WorkspaceContext } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';

// A real evidence request to Youssef Aziz in AP's workspace "Demo" (seed.ts), for the specs that open its emailed link.
export const AP = 'ap@example.com';

/** Runs `work` as `email` in their active workspace (AP in Demo unless named), on its own connection. */
export async function asAp<T>(work: (ctx: WorkspaceContext, evidence: EvidenceContract) => Promise<T>, email = AP) {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const workspaces = createWorkspaces(db, audit);
    const [user] = await db.execute<{ id: string }>(sql`select id from identity."user" where email = ${email}`);
    const userId = user?.id ?? '';
    const workspaceId = (await workspaces.activeWorkspace(userId)) ?? '';
    return await workspaces.withWorkspace({ userId }, workspaceId, (ctx) =>
      // As the app composes it, without AI: a competency ask needs the application's job and its approved rubric.
      work(
        ctx,
        createEvidence(
          workspaces,
          audit,
          undefined,
          createCandidateJobResolver(createJobs(workspaces, audit)),
          undefined,
          undefined,
          createApprovedRubricReads().approvedRubric,
        ),
      ),
    );
  } finally {
    await db.$client.end();
  }
}

/** A fresh request to Youssef for Senior AI Engineer, sent: its id and the link's token. Any earlier one is closed. */
export const sendToYoussef = (takeHomeFor?: string, facts: FactAsk[] = []) =>
  asAp(async (ctx, evidence) => {
    const [ids] = await ctx.tx.execute<{ candidateId: string; jobId: string }>(sql`
      select (select id from candidates.person where display_name = 'Youssef Aziz') as "candidateId",
             (select id from jobs.job where title = 'Senior AI Engineer') as "jobId"`);
    const { candidateId = '', jobId = '' } = ids ?? {};
    const open = await evidence.getOpenRequest(ctx, candidateId, jobId);
    if (open) await evidence.closeRequest(ctx, open.id);
    const draft = await evidence.createDraftRequest(ctx, { candidateId, jobId });
    // These specs answer his two claims. The uncovered must-haves a draft also asks about (AIV-P1-564) are taken out
    // here; the rule is proven on PostgreSQL (tests/integration evidence-gap-requests) and in the unit tests.
    await ctx.tx.execute(sql`delete from evidence.request_item where request_id = ${draft.id} and kind = 'ask'`);
    // AIV-P1-561: the item quoting `takeHomeFor` is asked to be shown with a take-home exercise.
    const item = draft.items.find((i) => i.claim === takeHomeFor);
    if (item) await evidence.saveRequestItemAsk(ctx, draft.id, item.competencyId, 'take_home');
    if (facts.length) await evidence.saveRequestFacts(ctx, draft.id, facts);
    const { portalToken } = await evidence.sendRequest(
      ctx,
      draft.id,
      { message: 'Hi, a link please.', reason: 'Synthetic: missing evidence', followUp: false },
      async () => ({ messageId: crypto.randomUUID() }),
    );
    return { requestId: draft.id, token: portalToken };
  });

export const statusOf = (requestId: string) =>
  asAp(async (ctx) => {
    const [row] = await ctx.tx.execute<{ status: string }>(
      sql`select status from evidence.request where id = ${requestId}`,
    );
    return row?.status;
  });
