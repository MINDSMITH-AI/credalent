import { describe, expect, it } from 'vitest';
import { credalentSender, interviewTimesData, type InterviewTimesData, type Sender } from '../../domain/email.ts';
import { renderEmail } from './render.ts';

// AIV-P1-312: the candidate's choice of times, the recruiter's "a time was chosen", and the scorecard reminder the
// interviewer asked for. Synthetic cast (personas.md).
const ayesha: Sender = {
  name: 'Ayesha Perera',
  shortName: 'Ayesha',
  email: 'ayesha.perera@example.com',
  workspace: 'Meridian Talent',
};
const ctx = (sender: Sender) => ({
  locale: 'en' as const,
  timeZone: 'Asia/Dubai',
  origin: 'https://credalent.example',
  synthetic: false,
  sender,
});
const data: InterviewTimesData = {
  jobTitle: 'Senior AI Engineer',
  firstName: 'Huda',
  round: 1,
  roundName: null,
  times: [new Date('2026-12-08T10:00:00Z'), new Date('2026-12-09T06:00:00Z')],
  expiresAt: new Date('2026-12-09T06:00:00Z'),
  link: 'https://credalent.example/pick/c3ludGhldGlj',
  deleteUrl: 'https://credalent.example/l/delete/c2lnbmVk',
};

describe('interview-times template', () => {
  it('lists the times in Gulf time with one link, the ask highlighted, and no name in the subject', async () => {
    const { subject, text, html } = await renderEmail('interview-times', data, ctx(ayesha));
    expect(subject).toBe('Choose your interview time: Senior AI Engineer');
    await expect(text).toMatchFileSnapshot('__snapshots__/interview-times.txt');
    expect(html).toMatch(/<span class="e-hl"[^>]*>Choose a time<\/span>/);
    expect(html.match(/class="e-button"/g)).toHaveLength(1);
    expect(html).toContain(`href="${data.link}"`);
    expect(html).toContain(`href="${data.deleteUrl}"`);
  });

  it('refuses no time, four times and a missing delete link', () => {
    const at = new Date('2026-12-08T10:00:00Z');
    const { deleteUrl: _, ...withoutDelete } = data;
    for (const bad of [{ ...data, times: [] }, { ...data, times: [at, at, at, at] }, withoutDelete])
      expect(interviewTimesData.safeParse(bad).success).toBe(false);
  });
});

it('interview-time-picked: the job, the round and the time, with no reply address', async () => {
  const { subject, text } = await renderEmail(
    'interview-time-picked',
    {
      jobTitle: 'Senior AI Engineer',
      round: 1,
      scheduledAt: new Date('2026-12-09T06:00:00Z'),
      link: 'https://credalent.example/app/interviews',
    },
    ctx(credalentSender('Meridian Talent')),
  );
  expect(subject).toBe('Interview time chosen: Senior AI Engineer');
  await expect(text).toMatchFileSnapshot('__snapshots__/interview-time-picked.txt');
});

it('scorecard-reminder: the round, the job and the scorecard link', async () => {
  const { subject, text } = await renderEmail(
    'scorecard-reminder',
    {
      jobTitle: 'Senior AI Engineer',
      round: 1,
      scheduledAt: new Date('2026-12-07T04:30:00Z'),
      competencies: 2,
      link: 'https://credalent.example/app/interviews/0190d4a2-0000-7000-9000-000000000060',
    },
    ctx(credalentSender('Meridian Talent')),
  );
  expect(subject).toBe('Scorecard due: Round 1, Senior AI Engineer');
  await expect(text).toMatchFileSnapshot('__snapshots__/scorecard-reminder.txt');
});

// AIV-P2-008: the automatic reminder names the round and the job, never the candidate (AGENTS.md 1.2), and holds no
// evidence or score: only the link to the scorecard.
it('scorecard-overdue: the round, the job and the scorecard link; no candidate, evidence or score', async () => {
  const link = 'https://credalent.example/app/interviews/0190d4a2-0000-7000-9000-000000000060';
  const { subject, text } = await renderEmail(
    'scorecard-overdue',
    { jobTitle: 'Senior AI Engineer', round: 1, scheduledAt: new Date('2026-11-16T06:00:00Z'), link },
    ctx(ayesha),
  );
  expect(subject).toBe('Scorecard due: Round 1, Senior AI Engineer');
  expect(text).toContain(link);
  expect(text).not.toMatch(/of 100|backed by evidence/);
  await expect(text).toMatchFileSnapshot('__snapshots__/scorecard-overdue.txt');
});
