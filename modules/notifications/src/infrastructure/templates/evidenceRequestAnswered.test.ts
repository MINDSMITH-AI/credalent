import { expect, it } from 'vitest';
import { credalentSender, evidenceRequestAnsweredData, type EvidenceRequestAnsweredData } from '../../domain/email.ts';
import { renderEmail } from './render.ts';

// AIV-P2-163: the recruiter hears that a candidate answered their evidence request, with the job and the profile link
// only. Synthetic cast (personas.md): Sara Al Qahtani answered Ayesha's request.

const ctx = {
  locale: 'en' as const,
  timeZone: 'Asia/Dubai',
  origin: 'https://credalent.example',
  synthetic: false,
  sender: credalentSender('Meridian Talent'),
};
const data: EvidenceRequestAnsweredData = {
  jobTitle: 'Senior AI Engineer',
  link: 'https://credalent.example/app/candidates/0190d4a2-0000-7000-8000-00000000c001?job=0190d4a2-0000-7000-8000-000000000b01',
};
const SARA = ['Sara', 'Al Qahtani', 'sara.alqahtani@example.com'];
const ANSWER = 'Gulf Arabic and Levantine';

it('evidence-request-answered: a fixed subject, the job and the profile link, and no candidate value', async () => {
  // SAFETY: mutation check: subject -> "Sara Al Qahtani answered your evidence request" in en.json -> this test failed
  const { subject, html, text } = await renderEmail('evidence-request-answered', data, ctx);
  expect(subject).toBe('A candidate answered your evidence request');
  for (const value of [...SARA, ANSWER]) {
    expect(subject).not.toContain(value);
    expect(html).not.toContain(value);
    expect(text).not.toContain(value);
  }
  expect(html).not.toContain('class="e-hl"');
  await expect(text).toMatchFileSnapshot('__snapshots__/evidence-request-answered.txt');
});

it('evidence-request-answered: refuses any field that could carry the candidate or their answers', () => {
  // SAFETY: mutation check: z.strictObject -> z.object in evidenceRequestAnsweredData -> this test failed
  for (const extra of [{ candidate: 'Sara Al Qahtani' }, { answers: [ANSWER] }, { score: 75 }])
    expect(evidenceRequestAnsweredData.safeParse({ ...data, ...extra }).success).toBe(false);
  expect(evidenceRequestAnsweredData.safeParse({ ...data, link: 'javascript:alert(1)' }).success).toBe(false);
});
