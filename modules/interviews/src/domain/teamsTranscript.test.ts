import { describe, expect, it } from 'vitest';
import { linesOf, meetingExpired, speakerRoles, type Participant } from './teamsTranscript.ts';

// AIV-P2-100: whose words each line of a Teams transcript is, from who Graph says took part.
const AYESHA = 'ayesha-account';
const RAMI = 'rami-account';
const people: Participant[] = [
  { id: AYESHA, name: 'Ayesha Perera' },
  { id: RAMI, name: 'Rami Panel' },
  { id: 'lina-account', name: 'Lina Haddad' },
  { id: null, name: 'Daniel' },
];
const interviewers = new Set([AYESHA, RAMI]);

describe('speaker roles', () => {
  it('the organiser and the connected interviewer, the one guest as candidate, anyone else as other', () => {
    expect([
      ...(speakerRoles(['Rami Panel', 'Daniel', 'Ayesha Perera', 'Lina Haddad'], people, interviewers) ?? []),
    ]).toEqual([
      ['Rami Panel', 'interviewer'],
      ['Daniel', 'candidate'],
      ['Ayesha Perera', 'interviewer'],
      ['Lina Haddad', 'other'],
    ]);
  });

  it.each([
    ['no guest', people.slice(0, 3), ['Rami Panel']],
    ['a guest who never speaks: the candidate may be one of the others', people, ['Rami Panel', 'Lina Haddad']],
    ['two guests', [...people, { id: null, name: 'Client' }], ['Rami Panel', 'Daniel']],
    ['a speaker Graph does not list', people, ['Rami Panel', 'Someone']],
    ['two people of one name', [...people, { id: 'x', name: 'Rami Panel' }], ['Rami Panel']],
    ['a guest with no name', [...people.slice(0, 3), { id: null, name: null }], ['Rami Panel', 'Daniel']],
  ])('%s: nobody is guessed', (_what, taking, speakers) => {
    expect(speakerRoles(speakers, taking, interviewers)).toBeNull();
  });
});

const cue = (speaker: string | null, startMs: number) => ({ speaker, startMs, endMs: startMs + 1000, text: 'words' });

describe('the lines to store', () => {
  const cues = [cue('Rami Panel', 0), cue('Daniel', 1000), cue(null, 2000), cue('Rami Panel', 3000)];

  it('carry roles where they are known, and a speaker number, never a name, where they are not', () => {
    const roles = speakerRoles(['Rami Panel', 'Daniel'], people, interviewers);
    expect(linesOf(cues, roles).map((l) => [l.role, l.speaker])).toEqual([
      ['interviewer', null],
      ['candidate', null],
      ['unclear', null],
      ['interviewer', null],
    ]);
    const unknown = linesOf(cues, null);
    expect(unknown.map((l) => [l.role, l.speaker])).toEqual([
      ['unclear', 1],
      ['unclear', 2],
      ['unclear', null],
      ['unclear', 1],
    ]);
    expect(JSON.stringify(unknown)).not.toMatch(/Rami|Daniel/);
  });
});

it('a meeting is too old 60 days after it took place', () => {
  const now = new Date('2026-12-26T00:00:00Z');
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);
  expect([meetingExpired(ago(70), now), meetingExpired(ago(59), now), meetingExpired(null, now)]).toEqual([
    true,
    false,
    false,
  ]);
});
