import 'server-only';
import type { PickPage } from '@credalent/interviews';
import { INTERVIEW_MINUTES } from '@credalent/notifications';
import { getTimePicks } from '@/server/interviews';
import type { PickLoad, PickView } from '../domain/pickTime.ts';
import { pickAllowed } from './limit.ts';

export const toPickView = (page: PickPage): PickView => ({
  ...page,
  minutes: INTERVIEW_MINUTES,
  times: page.times.map(({ at, gone }) => ({ at: at.toISOString(), gone })),
});

/**
 * The page behind a choose-a-time link (AIV-P1-312). Opening it changes nothing, as mail scanners open links. Every link
 * that is not open is `gone`, with nothing about which or whose.
 */
export async function loadPick(token: string): Promise<PickLoad> {
  if (!(await pickAllowed())) return { status: 'limited' };
  const page = await getTimePicks().openPick(token);
  return page ? { status: 'open', page: toPickView(page) } : { status: 'gone' };
}
