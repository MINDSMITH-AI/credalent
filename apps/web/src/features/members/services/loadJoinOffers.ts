import 'server-only';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { User } from '@credalent/identity';
import { getWorkspaces } from '@/server/workspace';
import type { AskOffer } from '../domain/join.ts';

/**
 * The workspaces a signed-in person with no workspace may ask to join (AIV-P2-218). `user` is the session's own, read
 * from identity, whose email is always a verified one; the domain is never input.
 */
export async function loadJoinOffers(user: Pick<User, 'id' | 'email'>): Promise<AskOffer[]> {
  const offers = await getWorkspaces().joinOffers({ userId: user.id, email: user.email });
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return offers.map(({ workspaceId, name: workspace, waiting }) => ({
    workspaceId,
    waiting,
    ask: t('members.joinAsk.ask', { workspace }),
    waitingText: t('members.joinAsk.waiting', { workspace }),
  }));
}
