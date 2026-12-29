import type { ConnectOutlookOutcome } from '@credalent/intake';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionUserId } from '@/server/auth';
import { env } from '@/server/env';
import { getOutlook, OUTLOOK_COOKIE } from '@/server/outlook';
import { workspaceSteps } from '@/server/workspace';

const answerSchema = z.object({
  state: z.string().min(1).max(2048),
  code: z.string().min(1).max(4096).optional(),
  error: z.string().min(1).max(200).optional(),
  description: z.string().max(4096).optional(),
});

/**
 * Microsoft's answer to "Connect Outlook" (AIV-P2-173): the module checks the member, workspace and browser, then asks
 * Microsoft between its transactions (`workspaceSteps`). Always on to Settings with a fixed word, so no page address
 * carries the code or the state. Its query is never logged.
 */
export async function GET(request: Request) {
  const { AUTH_URL } = env();
  if (!AUTH_URL || !getOutlook().available) return new Response(null, { status: 404 });
  const query = new URL(request.url).searchParams;
  const answer = answerSchema.safeParse({
    state: query.get('state') ?? undefined,
    code: query.get('code') ?? undefined,
    error: query.get('error') ?? undefined,
    description: query.get('error_description') ?? undefined,
  });
  const jar = await cookies();
  const verifier = jar.get(OUTLOOK_COOKIE)?.value;
  // SAFETY: used once: the browser gives the verifier up with the first answer, whatever that is.
  jar.delete({ name: OUTLOOK_COOKIE, path: '/api/outlook' });
  const outcome: ConnectOutlookOutcome =
    answer.success && verifier && (await getSessionUserId())
      ? await getOutlook().finishOutlookConnect(workspaceSteps(), { ...answer.data, verifier })
      : 'failed';
  return NextResponse.redirect(new URL(`/app/settings?outlook=${outcome}#integrations`, AUTH_URL), {
    status: 303,
    headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}
