'use server';

import { CONNECT_MINUTES } from '@credalent/interviews';
import type { Route } from 'next';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { env } from '@/server/env';
import { CONSENT_COOKIE, getTeams, TEAMS_COOKIE } from '@/server/teams';
import { workspaceAction } from '@/server/workspace';

const start = workspaceAction('interview.schedule', (ctx) => getTeams().startTeamsConnect(ctx), {
  input: z.undefined(),
});

/** "Connect Microsoft Teams" (AIV-P1-198): admins and recruiters, for themselves only; on to Microsoft's sign-in. */
export async function connectTeams(): Promise<void> {
  await goToMicrosoft(await start(undefined), TEAMS_COOKIE);
}

/** On to Microsoft, the verifier kept in this browser's `cookie` for the way back; nothing without the app registration. */
async function goToMicrosoft(started: { url: string; verifier: string } | null, cookie: string): Promise<void> {
  if (!started) return;
  (await cookies()).set(cookie, started.verifier, {
    httpOnly: true,
    secure: env().AUTH_URL?.startsWith('https:') ?? true,
    // Lax: Microsoft's redirect back is a top-level navigation from another site.
    sameSite: 'lax',
    path: '/api/teams',
    maxAge: CONNECT_MINUTES * 60,
  });
  redirect(started.url as Route);
}

const disconnect = workspaceAction('interview.schedule', (ctx) => getTeams().disconnectTeams(ctx), {
  input: z.undefined(),
});

/** "Disconnect": the member's own stored tokens go; meetings already created stay. */
export async function disconnectTeams(): Promise<void> {
  await disconnect(undefined);
  // The Schedule dialog no longer offers to create a meeting.
  revalidatePath('/app', 'layout');
}

const allow = workspaceAction('workspace.settings', (ctx) => getTeams().startTranscriptConsent(ctx), {
  input: z.undefined(),
});

/** "Allow Teams transcripts" (AIV-P2-100): workspace admins; on to the page where their Microsoft 365 admin approves. */
export async function allowTeamsTranscripts(): Promise<void> {
  await goToMicrosoft(await allow(undefined), CONSENT_COOKIE);
}
