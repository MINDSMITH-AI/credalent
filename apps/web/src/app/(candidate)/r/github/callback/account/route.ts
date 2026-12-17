import { getMyRequest } from '@/server/candidateApplications';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { candidateSite } from '@/server/flags';
import { finishGitHubCallback } from '@/server/githubCallback';
import { publicEntry } from '@/server/publicEntry';

export const GET = publicEntry('github proof callback, signed-in candidate', async (request: Request) => {
  candidateSite();
  return finishGitHubCallback(request, async (requestId) => {
    const user = await getCandidateSessionUserId();
    return user ? getMyRequest(user, requestId) : null;
  });
});
