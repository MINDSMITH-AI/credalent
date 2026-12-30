'use server';

import { OUTLOOK_CONNECT_MINUTES } from '@credalent/intake';
import { JOBS_IN_REACH } from '@credalent/workspaces';
import type { Route } from 'next';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { env } from '@/server/env';
import { getOutlook, OUTLOOK_COOKIE } from '@/server/outlook';
import { workspaceAction } from '@/server/workspace';

// The action intake's own check asks (a recruiter in a group is refused `candidate.create` with no job).
const start = workspaceAction('application.triage', (ctx) => getOutlook().startOutlookConnect(ctx), {
  input: z.undefined(),
  resource: async () => JOBS_IN_REACH,
});

/** "Connect Outlook" (AIV-P2-173): admins and recruiters, for their own mailbox only; on to Microsoft's sign-in. */
export async function connectOutlook(): Promise<void> {
  const started = await start(undefined);
  if (!started) return;
  (await cookies()).set(OUTLOOK_COOKIE, started.verifier, {
    httpOnly: true,
    secure: env().AUTH_URL?.startsWith('https:') ?? true,
    // Lax: Microsoft's redirect back is a top-level navigation from another site.
    sameSite: 'lax',
    path: '/api/outlook',
    maxAge: OUTLOOK_CONNECT_MINUTES * 60,
  });
  redirect(started.url as Route);
}

const disconnect = workspaceAction('file.download', (ctx) => getOutlook().disconnectOutlook(ctx), {
  input: z.undefined(),
  resource: async () => JOBS_IN_REACH,
});

/** "Disconnect", after its preview: the member's own stored tokens go; applications already filed stay. */
export async function disconnectOutlook(): Promise<void> {
  // After commit: Microsoft is asked to drop the member's subscriptions.
  await (
    await disconnect(undefined)
  )();
  revalidatePath('/app', 'layout');
}
