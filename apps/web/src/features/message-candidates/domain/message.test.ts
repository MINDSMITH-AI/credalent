import { describe, expect, it } from 'vitest';
import { FIELDS, fillFields, kindOf, messageHref, subjectProblem } from './message.ts';

// AIV-P2-073, AIV-P2-074: the pure rules of Message candidates. Synthetic cast (personas.md).

const tokens = { firstName: '[First name]', job: '[Job]', round: '[Round details]' };
const sara = { firstName: 'Sara', job: 'Senior AI Engineer', round: 'Round 2' };
const NAMES = ['Sara Al Qahtani', 'Arjun Menon', 'Huda Al Mansoori'];

describe('subjectProblem', () => {
  // SAFETY: mutation check: made subjectProblem return null always -> this test failed
  it.each([
    ['Sara, you scored 75', 'a first name and a score'],
    ['Interview with Menon', 'a family name'],
    ['You rank #1 for Senior AI Engineer', 'a rank'],
    ['75/100 on Senior AI Engineer', 'a score as a fraction'],
    ['Your 80% match', 'a percentage'],
  ])('refuses "%s" (%s)', (subject) => {
    expect(subjectProblem(subject, NAMES)).toBe('subject');
  });

  it.each([
    'An update on your application: Senior AI Engineer',
    'Interview dates have moved: Senior AI Engineer',
    'Round 2 interviews have moved',
  ])('lets "%s" go: the job and a round are not a score', (subject) => {
    expect(subjectProblem(subject, NAMES)).toBeNull();
  });

  it('checks every recipient’s name, not only the first, and ignores a person with no name yet', () => {
    expect(subjectProblem('A note for Huda', NAMES)).toBe('subject');
    expect(subjectProblem('An update', [null])).toBeNull();
  });
});

describe('fillFields', () => {
  it('fills each person’s own first name, the job and the round', () => {
    expect(fillFields('Dear [First name], [Job] moves you to [Round details].', 'advance', tokens, sara)).toBe(
      'Dear Sara, Senior AI Engineer moves you to Round 2.',
    );
  });

  it('a recruiter’s own message offers First name and Job only, so a round field stays as written', () => {
    expect(FIELDS.own).toEqual(['firstName', 'job']);
    expect(fillFields('[First name]: [Round details]', 'own', tokens, sara)).toBe('Sara: [Round details]');
  });

  it('leaves a person with no name yet with an empty first name, never another person’s', () => {
    expect(fillFields('Hi [First name].', 'own', tokens, { ...sara, firstName: null })).toBe('Hi .');
  });
});

describe('kindOf and messageHref', () => {
  it('names the three message templates and no other', () => {
    expect(kindOf('decision-advance')).toBe('advance');
    expect(kindOf('recruiter-message')).toBe('own');
    expect(kindOf('interview-invitation')).toBeNull();
  });

  it('carries opaque ids only', () => {
    expect(messageHref('j1', { selected: ['a1', 'a2'] })).toBe('/app/jobs/j1/message?selected=a1,a2');
    expect(messageHref('j1', { pack: 'p1' })).toBe('/app/jobs/j1/message?pack=p1');
  });
});
