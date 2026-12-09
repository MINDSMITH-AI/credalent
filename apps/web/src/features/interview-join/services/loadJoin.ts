import 'server-only';
import { CONSENT_VERSION, GUIDELINES_VERSION, type JoinPage } from '@credalent/interviews';
import { getInterviewJoin } from '@/server/interviews';
import type { JoinLoad, JoinView } from '../domain/joinInterview.ts';
import { joinAllowed } from './limit.ts';

export const toJoinView = ({ guidelinesVersion, scheduledAt, consent, ...page }: JoinPage): JoinView => ({
  ...page,
  consent: consent && {
    transcription: consent.transcription,
    challenges: consent.challenges,
    extraTime: consent.extraTime,
  },
  consentWording: consent?.wordingVersion ?? CONSENT_VERSION,
  scheduledAt: scheduledAt.toISOString(),
  wording: guidelinesVersion ?? GUIDELINES_VERSION,
  read: guidelinesVersion !== null,
});

/**
 * The candidate's interview page (AIV-P1-199). Opening it changes nothing, as mail scanners open links. Every link that
 * is not open is `gone`, with nothing about which or whose.
 */
export async function loadJoin(token: string): Promise<JoinLoad> {
  if (!(await joinAllowed())) return { status: 'limited' };
  const page = await getInterviewJoin().openJoin(token);
  return page ? { status: 'open', page: toJoinView(page) } : { status: 'gone' };
}
