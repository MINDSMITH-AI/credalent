// Microsoft's sign-in and Graph for a recruiter's Outlook (AIV-P2-173, ADR-034): the only file that calls them, with
// `fetch`. Its answers hold tokens and mail, so a failure keeps the HTTP status and nothing else.
import { log } from '@credalent/observability';
import { z } from 'zod';
import type { OutlookAuth } from '../application/outlook.ts';
import { needsAdmin } from '../domain/outlook.ts';

// Work and school accounts of any organisation; no personal Microsoft account.
const AUTHORITY = 'https://login.microsoftonline.com/organizations/oauth2/v2.0';
// Read only: the mail of the signed-in member, and a refresh token to read it later. Nothing that sends or changes.
export const OUTLOOK_SCOPE = 'offline_access https://graph.microsoft.com/Mail.Read';

const tokens = z.object({ access_token: z.string().min(1), refresh_token: z.string().min(1) });
const refusal = z.object({ error: z.string(), error_description: z.string().optional() });

export type OutlookAppSettings = { clientId: string; clientSecret: string; callback: string };

export function createOutlookAuth({ clientId, clientSecret, callback }: OutlookAppSettings): OutlookAuth {
  /** Microsoft's JSON answer, or null when it could not be reached or answered something else. */
  async function token(grant: Record<string, string>): Promise<unknown> {
    try {
      const response = await fetch(`${AUTHORITY}/token`, {
        method: 'POST',
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          scope: OUTLOOK_SCOPE,
          ...grant,
        }),
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) log.warn({ area: 'outlook', 'http.status_code': response.status }, 'token request refused');
      return await response.json();
    } catch (error) {
      log.warn(
        { area: 'outlook', 'error.type': error instanceof Error ? error.name : 'unknown' },
        'token request failed',
      );
      return null;
    }
  }

  return {
    authorizeUrl: ({ state, challenge }) =>
      `${AUTHORITY}/authorize?${new URLSearchParams({
        client_id: clientId,
        response_type: 'code',
        response_mode: 'query',
        redirect_uri: callback,
        scope: OUTLOOK_SCOPE,
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        prompt: 'select_account',
      })}`,

    async exchange({ code, verifier }) {
      const answer = await token({
        grant_type: 'authorization_code',
        code,
        redirect_uri: callback,
        code_verifier: verifier,
      });
      const refused = refusal.safeParse(answer);
      if (refused.success)
        return needsAdmin(refused.data.error, refused.data.error_description) ? 'admin_consent' : 'failed';
      const granted = tokens.safeParse(answer);
      if (!granted.success) return 'failed';
      return { accessToken: granted.data.access_token, refreshToken: granted.data.refresh_token };
    },

    async refresh(refreshToken) {
      const answer = await token({ grant_type: 'refresh_token', refresh_token: refreshToken });
      const granted = tokens.safeParse(answer);
      if (granted.success) return { accessToken: granted.data.access_token, refreshToken: granted.data.refresh_token };
      // `interaction_required`: the organisation now asks for something only a new sign-in gives.
      const refused = refusal.safeParse(answer).data?.error ?? '';
      return ['invalid_grant', 'interaction_required'].includes(refused) ? 'access_ended' : 'failed';
    },
  };
}
