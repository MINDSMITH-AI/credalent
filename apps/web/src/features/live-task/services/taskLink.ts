'use server';

import { log } from '@credalent/observability';
import { unstable_rethrow } from 'next/navigation';
import { getTaskLinks } from '@/server/interviews';
import { publicEntry } from '@/server/publicEntry';
import { taskActionSchema, type TaskResult } from '../domain/liveTask.ts';
import { taskAllowed } from './limit.ts';

/**
 * The candidate's live task page (AIV-P2-055): start the time box, save or submit the answer, ask for more time. Next's
 * server actions refuse a cross-site post (their Origin check), so no cookie is needed. The answer, the disclosure and
 * the token reach no log (AGENTS.md 1.2): a failure is logged by its error's name only.
 */
export const taskLinkAction = publicEntry(
  "the link's token is the only credential: it reads and writes its own live task only, in its workspace",
  async (input: unknown): Promise<TaskResult> => {
    if (!(await taskAllowed())) return { status: 'limited' };
    const parsed = taskActionSchema.safeParse(input);
    if (!parsed.success) return { status: 'gone' };
    const action = parsed.data;
    const links = getTaskLinks();
    try {
      const outcome =
        'answer' in action
          ? await links.saveAnswer(
              action.token,
              { answer: action.answer, format: action.format, disclosure: action.disclosure },
              action.op === 'submit',
            )
          : action.op === 'start'
            ? await links.startTask(action.token)
            : await links.askForTime(action.token);
      if (outcome === 'sent') return { status: 'sent' };
      return outcome ? { status: 'open', page: outcome } : { status: 'gone' };
    } catch (error) {
      unstable_rethrow(error);
      log.error(
        { area: 'live-task', 'error.type': error instanceof Error ? error.name : 'unknown' },
        'live task answer not saved',
      );
      return { status: 'failed' };
    }
  },
);
