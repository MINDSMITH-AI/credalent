import { NextResponse } from 'next/server';
import { z } from 'zod';
import { finishGitHubCallback } from '@/server/githubCallback';
import { callbackPath, githubSettings, proofReturnKey } from '@/server/githubProof';
import { publicEntry } from '@/server/publicEntry';

export const GET = publicEntry('github proof callback', async (request: Request) => {
  const settings = githubSettings();
  // A signed-in candidate's flow reads their session, which only the candidate site may (ADR-009): pass it on there.
  if (settings && z.uuid().safeParse(await proofReturnKey()).success)
    return NextResponse.redirect(new URL(`${callbackPath}/account${new URL(request.url).search}`, settings.callback), {
      status: 303,
      headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
    });
  return finishGitHubCallback(request, async () => null);
});
