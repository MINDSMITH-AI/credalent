// Microsoft's sign-in and Graph for the Teams connection (AIV-P1-198, ADR-020): the only file that calls them for a
// member, with `fetch` (microsoftApp.ts reads transcripts as the app). Its answers can hold tokens and calendar data, so a failure keeps the HTTP status and nothing else.
import { log } from '@credalent/observability';
import { z } from 'zod';
import type { Microsoft } from '../application/teams.ts';
import { EVENT_MARK, needsAdmin } from '../domain/teams.ts';

// Work and school accounts of any organisation; no personal Microsoft account.
const AUTHORITY = 'https://login.microsoftonline.com/organizations/oauth2/v2.0';
const GRAPH = 'https://graph.microsoft.com/v1.0';
// `profile` gives the account's object id; User.Read, on /organization, only its id, name and domains.
const SCOPE = 'openid profile offline_access User.Read Calendars.ReadWrite';

const tokens = z.object({ access_token: z.string().min(1), refresh_token: z.string().min(1) });
const refusal = z.object({ error: z.string(), error_description: z.string().optional() });
const claims = z.object({ aud: z.string(), tid: z.uuid(), oid: z.uuid() });
const organisations = z.object({ value: z.array(z.object({ displayName: z.string().trim().min(1).max(256) })).min(1) });
const created = z.object({ onlineMeeting: z.object({ joinUrl: z.string() }) });

/** The JSON answer and its status, or null when Microsoft could not be reached or answered something else. */
async function call(url: string, init: RequestInit, what: string) {
  try {
    const response = await fetch(url, {
      ...init,
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    const body: unknown = await response.json();
    if (!response.ok) log.warn({ area: 'teams', 'http.status_code': response.status }, `${what} refused`);
    return { status: response.status, body };
  } catch (error) {
    log.warn({ area: 'teams', 'error.type': error instanceof Error ? error.name : 'unknown' }, `${what} failed`);
    return null;
  }
}

export type MicrosoftSettings = { clientId: string; clientSecret: string; callback: string; consentCallback: string };

export function createMicrosoft(settings: MicrosoftSettings): Microsoft {
  const { clientId, clientSecret, callback, consentCallback } = settings;

  const token = (grant: Record<string, string>) =>
    call(
      `${AUTHORITY}/token`,
      {
        method: 'POST',
        body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, scope: SCOPE, ...grant }),
      },
      'microsoft token request',
    );

  return {
    authorizeUrl: ({ state, challenge }) =>
      `${AUTHORITY}/authorize?${new URLSearchParams({
        client_id: clientId,
        response_type: 'code',
        response_mode: 'query',
        redirect_uri: callback,
        scope: SCOPE,
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        prompt: 'select_account',
      })}`,

    adminConsentUrl: (state) =>
      `https://login.microsoftonline.com/organizations/v2.0/adminconsent?${new URLSearchParams({
        client_id: clientId,
        // Every application permission on the registration: Microsoft takes no shorter list for them.
        scope: 'https://graph.microsoft.com/.default',
        redirect_uri: consentCallback,
        state,
      })}`,

    async exchange({ code, verifier }) {
      const answer = await token({
        grant_type: 'authorization_code',
        code,
        redirect_uri: callback,
        code_verifier: verifier,
      });
      const refused = refusal.safeParse(answer?.body);
      if (refused.success)
        return needsAdmin(refused.data.error, refused.data.error_description) ? 'admin_consent' : 'failed';
      const granted = tokens.extend({ id_token: z.string() }).safeParse(answer?.body);
      if (!granted.success) return 'failed';
      const account = readClaims(granted.data.id_token);
      // Read straight from Microsoft over TLS, so its signature adds nothing (OpenID Connect Core 3.1.3.7); the audience
      // must still be this app.
      if (account?.aud !== clientId) return 'failed';
      return {
        tenantId: account.tid,
        objectId: account.oid,
        accessToken: granted.data.access_token,
        refreshToken: granted.data.refresh_token,
      };
    },

    async refresh(refreshToken) {
      const answer = await token({ grant_type: 'refresh_token', refresh_token: refreshToken });
      const granted = tokens.safeParse(answer?.body);
      if (granted.success) return { accessToken: granted.data.access_token, refreshToken: granted.data.refresh_token };
      // `interaction_required`: the organisation now asks for something only a new sign-in gives, such as a second factor.
      const refused = refusal.safeParse(answer?.body).data?.error ?? '';
      return ['invalid_grant', 'interaction_required'].includes(refused) ? 'access_ended' : 'failed';
    },

    async organisation(accessToken) {
      const answer = await call(
        `${GRAPH}/organization?$select=displayName`,
        { headers: { authorization: `Bearer ${accessToken}` } },
        'microsoft organisation request',
      );
      return organisations.safeParse(answer?.body).data?.value[0]?.displayName ?? null;
    },

    // Microsoft does not say what a repeated `transactionId` answers: the first event, or a refusal as a duplicate (409).
    // Both end with the first event's join link.
    // shortcut: assumes no third answer, and that the organisation's Teams policy allows transcription in a meeting made this
    // way; when the live check (docs/runbooks/microsoft-teams-app.md) shows it off, set `allowTranscription` on the meeting
    // with OnlineMeetings.ReadWrite.
    async createEvent(accessToken, event) {
      const headers = { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' };
      const what = 'microsoft calendar event request';
      const answer = await call(`${GRAPH}/me/events`, { method: 'POST', headers, body: JSON.stringify(event) }, what);
      if (answer?.status !== 409) return joinLink(answer?.body);
      const marked = `ep/id eq '${EVENT_MARK}' and ep/value eq '${event.transactionId}'`;
      const query = new URLSearchParams({
        $filter: `singleValueExtendedProperties/any(ep: ${marked})`,
        $select: 'onlineMeeting',
      });
      const first = await call(`${GRAPH}/me/events?${query}`, { headers }, what);
      return joinLink(z.object({ value: z.array(z.unknown()) }).safeParse(first?.body).data?.value[0]);
    },
  };
}

/** The event's join link; null for a refusal, which has none. */
const joinLink = (event: unknown) => created.safeParse(event).data?.onlineMeeting.joinUrl ?? null;

function readClaims(idToken: string) {
  try {
    return claims.safeParse(JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8'))).data;
  } catch {
    return undefined;
  }
}
