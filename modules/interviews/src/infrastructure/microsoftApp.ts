// Credalent's own access to a customer's Teams transcripts (AIV-P2-100, ADR-020): application permissions the customer's
// admin granted, for the organisers their access policy names. Request addresses hold the join link and answers hold the
// call's words, so nothing of either is logged or put in an error: only the status.
import { log } from '@credalent/observability';
import { z } from 'zod';
import { MicrosoftBusy, type FetchPorts } from '../application/teamsTranscripts.ts';
import type { Participant } from '../domain/teamsTranscript.ts';

const GRAPH = 'https://graph.microsoft.com/v1.0';
/** Microsoft's wait when it names none. */
const DEFAULT_WAIT = 30;
/** The app is not in the tenant any more, or lost its permission: the customer's admin took it away. */
const REMOVED = [700016, 7000229, 500011, 65001];

const identity = z.object({ id: z.string().nullish(), displayName: z.string().nullish() }).nullish();
const participant = z.object({ identity: z.object({ user: identity, guest: identity }).nullish() });
const meetings = z.object({
  value: z.array(
    z.object({
      id: z.string().min(1),
      participants: z.object({ organizer: participant.nullish(), attendees: z.array(participant).nullish() }).nullish(),
    }),
  ),
});
const transcripts = z.object({
  value: z.array(z.object({ id: z.string().min(1), createdDateTime: z.iso.datetime() })),
});

const signedIn = z.object({
  access_token: z.string().min(1).optional(),
  error_codes: z.array(z.number()).optional(),
});

const person = ({ identity: who }: z.output<typeof participant>): Participant => ({
  id: who?.user?.id ?? null,
  name: who?.user?.displayName ?? who?.guest?.displayName ?? null,
});

/** Microsoft's JSON as `schema`; anything else is a fault to try again, never quoted (a parse error repeats the body). */
async function read<T extends z.ZodType>(response: Response, schema: T): Promise<z.output<T>> {
  const parsed = schema.safeParse(await response.json().catch(() => undefined));
  if (!parsed.success) throw new Error('Microsoft answered something else');
  return parsed.data;
}

/** Sends it; a 429 or an answer Microsoft may give differently later throws, with the status only. */
async function send(url: string, init: RequestInit): Promise<Response> {
  // Redirects are followed, unlike a token request's: Microsoft may hand a transcript's content over from its storage.
  const response = await fetch(url, { ...init, cache: 'no-store', signal: AbortSignal.timeout(20_000) }).catch(() => {
    throw new Error('Microsoft could not be reached');
  });
  if (response.ok) return response;
  log.info({ area: 'teams', 'http.status_code': response.status }, 'teams transcript request refused');
  if (response.status === 429) throw new MicrosoftBusy(Number(response.headers.get('retry-after')) || DEFAULT_WAIT);
  if (response.status >= 500) throw new Error(`Microsoft answered ${response.status}`);
  return response;
}

export const createMeetingTranscripts =
  ({
    clientId,
    clientSecret,
  }: {
    clientId: string;
    clientSecret: string;
  }): NonNullable<FetchPorts['meetingTranscript']> =>
  async ({ tenantId, organisers, joinUrl, from, to }) => {
    const signIn = await send(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
      method: 'POST',
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'client_credentials',
        scope: 'https://graph.microsoft.com/.default',
      }),
    });
    const { access_token: token, error_codes: codes = [] } = await read(signIn, signedIn);
    if (!token) {
      if (codes.some((code) => REMOVED.includes(code))) return 'access_removed';
      // Our own credential, not the customer's doing: retried, then "could not be fetched".
      throw new Error('Microsoft refused the app sign-in');
    }
    const get = (path: string, accept = 'application/json') =>
      send(`${GRAPH}${path}`, { headers: { authorization: `Bearer ${token}`, accept } });

    // The organiser is whichever connected member has the meeting in their calendar.
    // shortcut: asks once per member connected in the tenant; keep the organiser with the link when that is many.
    const filter = encodeURIComponent(`JoinWebUrl eq '${joinUrl.replaceAll("'", "''")}'`);
    let removed = false;
    for (const organiser of organisers) {
      const mine = `/users/${organiser}/onlineMeetings`;
      const looked = await get(`${mine}?$filter=${filter}`);
      if (looked.status === 403 || looked.status === 401) removed = true;
      const [meeting] = looked.ok ? (await read(looked, meetings)).value : [];
      if (!meeting) continue;
      const held = `${mine}/${encodeURIComponent(meeting.id)}/transcripts`;
      const listed = await get(held);
      if (listed.status === 403 || listed.status === 401) return 'access_removed';
      if (!listed.ok) return 'not_shared';
      // SAFETY: a link used again holds every call's transcript: only one that began around this interview is its own.
      // shortcut: transcription stopped and started again leaves several; the newest is taken, the rest are uploaded.
      const newest = (await read(listed, transcripts)).value
        .filter(({ createdDateTime: at }) => new Date(at) > from && new Date(at) < to)
        .toSorted((a, b) => b.createdDateTime.localeCompare(a.createdDateTime))[0];
      if (!newest) return 'no_transcript';
      const content = await get(`${held}/${encodeURIComponent(newest.id)}/content`, 'text/vtt');
      if (!content.ok) return 'not_shared';
      const { organizer, attendees } = meeting.participants ?? {};
      return {
        id: newest.id,
        startedAt: new Date(newest.createdDateTime),
        vtt: await content.text(),
        people: [{ id: organiser, name: organizer ? person(organizer).name : null }, ...(attendees ?? []).map(person)],
      };
    }
    return removed ? 'access_removed' : 'not_shared';
  };
