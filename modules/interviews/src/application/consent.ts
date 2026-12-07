import type { Tx } from '@credalent/db';
import type { WorkspaceContext } from '@credalent/workspaces';
import { consentInForce, type Consent, type ConsentRow } from '../domain/consent.ts';
import { visibleInterview, type Ports } from './interviews.ts';

// What the candidate answered about a transcript, live tasks and extra time (AIV-P1-200), read by the people who run the
// interview. The candidate's own page writes the rows (`recordConsent` in candidateLinks.ts). Nothing that scores,
// ranks or moves a candidate reads them: an architecture rule (`consent-not-assessed`) keeps it so.

/** The answers over one workspace-scoped transaction. Every method filters by `workspaceId`. Rows are never changed. */
export type ConsentStore = {
  append(row: ConsentRow): Promise<void>;
  /** Every answer of these interviews, any order. */
  forInterviews(workspaceId: string, interviewIds: string[]): Promise<ConsentRow[]>;
};

export type ConsentPorts = Pick<Ports, 'storeFor' | 'authorize' | 'jobResource'> & {
  consentsFor(tx: Tx): ConsentStore;
};

export function consentUseCases(ports: ConsentPorts) {
  /** The ids of the interviews the context may see (`interview.view` on their jobs): one check each. */
  async function viewable(ctx: WorkspaceContext, interviewIds: string[]) {
    const seen: string[] = [];
    // shortcut: one visibility check per interview; batch by job past ~100 interviews on a page.
    for (const id of new Set(interviewIds)) {
      const found = await visibleInterview(ports, ctx, id);
      if (!found) continue;
      await ports.authorize(ctx, 'interview.view', found.job);
      seen.push(id);
    }
    return seen;
  }

  async function listConsents(ctx: WorkspaceContext, interviewIds: string[]): Promise<Record<string, Consent>> {
    const ids = await viewable(ctx, interviewIds);
    const rows = await ports.consentsFor(ctx.tx).forInterviews(ctx.workspaceId, ids);
    const answers: Record<string, Consent> = {};
    for (const id of ids) {
      const inForce = consentInForce(rows.filter((row) => row.interviewId === id));
      if (inForce) answers[id] = inForce;
    }
    return answers;
  }

  return {
    listConsents,
    getConsent: async (ctx: WorkspaceContext, interviewId: string): Promise<Consent | null> =>
      (await listConsents(ctx, [interviewId]))[interviewId] ?? null,
  };
}
