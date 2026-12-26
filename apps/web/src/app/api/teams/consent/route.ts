import type { AllowOutcome } from '@credalent/interviews';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionUserId } from '@/server/auth';
import { env } from '@/server/env';
import { CONSENT_COOKIE, getTeams } from '@/server/teams';
import { inActiveWorkspace } from '@/server/workspace';

const answerSchema = z.object({
  state: z.string().min(1).max(2048),
  tenantId: z.uuid().optional(),
  error: z.string().min(1).max(200).optional(),
});

/**
 * Microsoft's answer to "Allow Teams transcripts" (AIV-P2-100): the module checks the admin, workspace and browser and
 * keeps the organisation's id. Always on to Settings with a fixed word, as `/api/teams/callback`.
 */
export async function GET(request: Request) {
  const { AUTH_URL } = env();
  if (!AUTH_URL || !getTeams().available) return new Response(null, { status: 404 });
  const query = new URL(request.url).searchParams;
  const answer = answerSchema.safeParse({
    state: query.get('state') ?? undefined,
    tenantId: query.get('tenant') ?? undefined,
    error: query.get('error') ?? undefined,
  });
  const jar = await cookies();
  const verifier = jar.get(CONSENT_COOKIE)?.value;
  // SAFETY: used once, as the connection's.
  jar.delete({ name: CONSENT_COOKIE, path: '/api/teams' });
  let outcome: AllowOutcome = 'expired';
  if (answer.success && verifier && (await getSessionUserId())) {
    const { data } = answer;
    outcome =
      (await inActiveWorkspace((ctx) => getTeams().finishTranscriptConsent(ctx, { ...data, verifier })))?.value ??
      'expired';
    revalidatePath('/app', 'layout');
  }
  return NextResponse.redirect(new URL(`/app/settings?transcripts=${outcome}#interviews`, AUTH_URL), {
    status: 303,
    headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}
