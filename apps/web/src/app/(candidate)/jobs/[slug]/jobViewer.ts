import { getCandidateAccounts } from '@/server/candidateAccounts';
import { getCandidateSessionUserId } from '@/server/candidateAuth';

// Keep the private account lookup outside the shared public listing and metadata reads.
export async function jobViewer(showPreparation: boolean, label: (key: string) => string) {
  const userId = await getCandidateSessionUserId();
  if (!userId || !showPreparation) return { signedIn: Boolean(userId), profile: null };
  const accounts = getCandidateAccounts();
  const profile = await accounts.withAccount(userId, async (ctx) => {
    const { headline, workType } = await accounts.getMyAccount(ctx);
    return headline?.trim() || (workType ? label(workType) : null);
  });
  return { signedIn: true, profile };
}
