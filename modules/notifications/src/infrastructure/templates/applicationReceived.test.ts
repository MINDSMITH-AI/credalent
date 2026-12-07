import { describe, expect, it } from 'vitest';
import { applicationReceivedData, credalentSender, type ApplicationReceivedData } from '../../domain/email.ts';
import { renderEmail } from './render.ts';

// AIV-P3-009: the application confirmation against the EApplied artboard and the ticket. Synthetic cast (personas.md).

const data: ApplicationReceivedData = {
  jobTitle: 'Senior AI Engineer',
  descriptor: 'A BNPL fintech',
  competencies: 'six',
  receivedAt: new Date('2026-11-18T07:00:00Z'),
  link: 'https://credalent.example/candidates/me',
  deleteUrl: 'https://credalent.example/l/delete/c2lnbmVkLXRva2Vu',
};
const ctx = {
  locale: 'en' as const,
  timeZone: 'Asia/Dubai',
  origin: 'https://credalent.example',
  synthetic: false,
  sender: credalentSender(data.descriptor),
};

describe('application-received template', () => {
  it('Scenario: Confirmation email: the job, what happens next, and the delete-data link', async () => {
    const { subject, html, text } = await renderEmail('application-received', data, ctx);
    expect(subject).toBe('Application sent for Senior AI Engineer');
    for (const body of [html, text]) {
      expect(body).toContain('A recruiter will review your work against the six competencies.');
      expect(body).toContain('A BNPL fintech');
      expect(body).toContain('https://credalent.example/candidates/me');
      expect(body).toContain('https://credalent.example/l/delete/c2lnbmVkLXRva2Vu');
      expect(body).toContain('Replies to this email are not read.');
    }
    await expect(text).toMatchFileSnapshot('__snapshots__/application-received.txt');
  });

  it('has no place for a score, a client or the applicant: the data is strict', () => {
    for (const extra of [{ backedScore: 62 }, { client: 'Gulf Talent Partners' }, { firstName: 'Priya' }])
      expect(applicationReceivedData.safeParse({ ...data, ...extra }).success).toBe(false);
  });
});
