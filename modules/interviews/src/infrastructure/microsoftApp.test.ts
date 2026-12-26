import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MicrosoftBusy } from '../application/teamsTranscripts.ts';
import { createMeetingTranscripts } from './microsoftApp.ts';

// AIV-P2-100: how a transcript is found and read from Graph, with `fetch` stubbed, what each refusal means, and that
// nothing Graph was asked or answered reaches a log or an error. Synthetic values only.
const logged = vi.hoisted(() => vi.fn());
vi.mock('@credalent/observability', () => ({ log: { warn: logged, info: logged, error: logged } }));

const CLIENT = '0190d4a2-0000-7000-8000-00000000c1d0';
const TENANT = '0190d4a2-0000-7000-8000-0000000007e0';
const AYESHA = '0190d4a2-0000-7000-8000-00000000061d';
const RAMI = '0190d4a2-0000-7000-8000-00000000061e';
const JOIN = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_synthetic%40thread.v2/0';
const VTT = 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n<v Daniel>I built the retrieval service.</v>\n';
const ask = createMeetingTranscripts({ clientId: CLIENT, clientSecret: 'client-secret-value' });
const meeting = {
  tenantId: TENANT,
  organisers: [RAMI, AYESHA],
  joinUrl: JOIN,
  from: new Date('2026-12-28T09:00:00Z'),
  to: new Date('2026-12-28T11:00:00Z'),
};

/** Microsoft's answers by the part of the address they are for; a test replaces one. */
let answers: Record<string, () => Response>;
const asked: string[] = [];
const signedIn = () => Response.json({ access_token: 'access-token-value' });
const refused =
  (status: number, headers = {}) =>
  () =>
    Response.json({ error: { message: 'graph-body-value' } }, { status, headers });

beforeEach(() => {
  asked.length = 0;
  answers = {
    token: signedIn,
    [`${RAMI}/onlineMeetings?`]: () => Response.json({ value: [] }),
    [`${AYESHA}/onlineMeetings?`]: () =>
      Response.json({
        value: [
          {
            id: 'meeting-1',
            participants: {
              organizer: { identity: { user: { id: AYESHA, displayName: 'Ayesha Perera' } } },
              attendees: [
                { identity: { user: { id: RAMI, displayName: 'Rami Panel' } } },
                { identity: { guest: { id: 'g1', displayName: 'Daniel' } } },
              ],
            },
          },
        ],
      }),
    '/transcripts': () =>
      Response.json({
        value: [
          { id: 'old', createdDateTime: '2026-12-28T10:00:00Z' },
          { id: 'new', createdDateTime: '2026-12-28T10:05:00.5Z' },
          // The same link, used again that afternoon and the day before.
          { id: 'afternoon', createdDateTime: '2026-12-28T14:00:00Z' },
          { id: 'yesterday', createdDateTime: '2026-12-27T10:00:00Z' },
        ],
      }),
    '/content': () => new Response(VTT),
  };
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    // The most exact match last: an address with /content also has /transcripts.
    const key = ['/content', '/transcripts', `${RAMI}/onlineMeetings?`, `${AYESHA}/onlineMeetings?`, 'token'].find(
      (part) => url.includes(part),
    );
    const answer = key && answers[key];
    if (!answer) throw new Error('unexpected address');
    return answer();
  });
});
afterEach(() => {
  expect(JSON.stringify(logged.mock.calls)).not.toMatch(
    /token-value|secret-value|body-value|meetup-join|retrieval|Daniel/,
  );
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it('finds the meeting by its join link among the connected organisers and reads its newest transcript as WebVTT', async () => {
  expect(await ask(meeting)).toEqual({
    id: 'new',
    startedAt: new Date('2026-12-28T10:05:00.500Z'),
    vtt: VTT,
    people: [
      { id: AYESHA, name: 'Ayesha Perera' },
      { id: RAMI, name: 'Rami Panel' },
      { id: null, name: 'Daniel' },
    ],
  });
  const lookup = new URL(asked[2] ?? '');
  expect(lookup.searchParams.get('$filter')).toBe(`JoinWebUrl eq '${JOIN}'`);
  // The link's own escapes are escaped again, as Graph compares the decoded value.
  expect(lookup.search).toContain('19%253ameeting');
  expect(asked.at(-1)).toBe(
    `https://graph.microsoft.com/v1.0/users/${AYESHA}/onlineMeetings/meeting-1/transcripts/new/content`,
  );
});

describe('each refusal', () => {
  it.each([
    [
      'the app is gone from the tenant',
      { token: () => Response.json({ error_codes: [700016] }, { status: 400 }) },
      'access_removed',
    ],
    [
      'no access policy or permission',
      { [`${RAMI}/onlineMeetings?`]: refused(403), [`${AYESHA}/onlineMeetings?`]: refused(403) },
      'access_removed',
    ],
    ['transcripts turned off for the app', { '/transcripts': refused(403) }, 'access_removed'],
    [
      'nobody connected has it in their calendar',
      { [`${AYESHA}/onlineMeetings?`]: () => Response.json({ value: [] }) },
      'not_shared',
    ],
    ['a meeting Graph does not know', { [`${AYESHA}/onlineMeetings?`]: refused(404) }, 'not_shared'],
    ['speakers may not be named', { '/content': refused(403) }, 'not_shared'],
    ['transcription was not turned on', { '/transcripts': () => Response.json({ value: [] }) }, 'no_transcript'],
  ])('%s', async (_what, over, status) => {
    Object.assign(answers, over);
    expect(await ask(meeting)).toBe(status);
  });

  it('429: waits as long as Retry-After says, or half a minute', async () => {
    answers['/transcripts'] = refused(429, { 'retry-after': '120' });
    await expect(ask(meeting)).rejects.toEqual(new MicrosoftBusy(120));
    answers['/transcripts'] = refused(429);
    await expect(ask(meeting)).rejects.toMatchObject({ name: 'MicrosoftBusy', seconds: 30 });
  });

  it('an answer that is not what Graph documents is a fault to try again, and is never quoted', async () => {
    for (const body of ['<v Daniel>I built', '{"value":"retrieval"}']) {
      answers['/transcripts'] = () => new Response(body);
      await expect(ask(meeting)).rejects.toThrow(/^Microsoft answered something else$/);
    }
  });

  it("Microsoft's own fault, or our credential's, is thrown to be tried again, with nothing of the answer in it", async () => {
    answers['/transcripts'] = refused(503);
    await expect(ask(meeting)).rejects.toThrow(/^Microsoft answered 503$/);
    answers['token'] = () =>
      Response.json({ error_codes: [7000215], error_description: 'graph-body-value' }, { status: 401 });
    await expect(ask(meeting)).rejects.toThrow(/^Microsoft refused the app sign-in$/);
    vi.stubGlobal('fetch', async () => {
      throw new Error(`could not reach ${JOIN}`);
    });
    await expect(ask(meeting)).rejects.toThrow(/^Microsoft could not be reached$/);
  });
});
