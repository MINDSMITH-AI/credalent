'use server';

import { log } from '@credalent/observability';
import { unstable_rethrow } from 'next/navigation';
import { getInterviewJoin } from '@/server/interviews';
import { publicEntry } from '@/server/publicEntry';
import { confirmSchema, type ConfirmResult } from '../domain/joinInterview.ts';
import { joinAllowed } from './limit.ts';
import { toJoinView } from './loadJoin.ts';

/**
 * "I have read the guidelines" (AIV-P1-199). Next's server actions refuse a cross-site post (their Origin check), so no
 * cookie is needed. Nothing about the candidate, the call's link or the token reaches a log (AGENTS.md 1.2).
 */
export const confirmGuidelines = publicEntry(
  "the link's token is the only credential: it records the tick of its own interview only, in its workspace",
  async (input: unknown): Promise<ConfirmResult> => {
    if (!(await joinAllowed())) return { status: 'limited' };
    const parsed = confirmSchema.safeParse(input);
    if (!parsed.success) return { status: 'gone' };
    try {
      const page = await getInterviewJoin().confirmGuidelines(parsed.data.token, parsed.data.version);
      return page ? { status: 'read', page: toJoinView(page) } : { status: 'gone' };
    } catch (error) {
      unstable_rethrow(error);
      log.error(
        { area: 'interview-join', 'error.type': error instanceof Error ? error.name : 'unknown' },
        'interview guidelines not recorded',
      );
      return { status: 'failed' };
    }
  },
);
