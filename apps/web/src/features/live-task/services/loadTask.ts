import 'server-only';
import { getTaskLinks } from '@/server/interviews';
import type { TaskLoad } from '../domain/liveTask.ts';
import { taskAllowed } from './limit.ts';

/**
 * The candidate's live task page (AIV-P2-055). Opening it changes nothing, as a chat app's link preview opens links:
 * the page's script starts the time box. Every link that is not open is `gone`, with nothing about which or whose.
 */
export async function loadTask(token: string): Promise<TaskLoad> {
  if (!(await taskAllowed())) return { status: 'limited' };
  const page = await getTaskLinks().openTask(token);
  return page ? { status: 'open', page } : { status: 'gone' };
}
