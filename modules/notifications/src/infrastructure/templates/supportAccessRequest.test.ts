import { describe, expect, it } from 'vitest';
import { credalentSender } from '../../domain/email.ts';
import { renderEmail } from './render.ts';

// AIV-P5-060: the admin's email about a support access request. Synthetic cast: Gulf Talent Partners.
const ctx = {
  locale: 'en' as const,
  timeZone: 'Asia/Dubai',
  origin: 'https://credalent.example',
  synthetic: false,
  sender: credalentSender('Gulf Talent Partners'),
};
const link = 'https://credalent.example/app/settings/support-access';

describe('support-access-request template', () => {
  it('Scenario: the admin is told the workspace, the reason and where to answer', async () => {
    const { subject, text, html } = await renderEmail(
      'support-access-request',
      { reason: 'Ticket 4418: email not delivered', link },
      ctx,
    );
    // Fixed words: no workspace, no reason, no person (AGENTS.md 1.2).
    expect(subject).toBe('Credalent support asks to look at your workspace');
    expect(text).toContain('GULF TALENT PARTNERS');
    expect(text).toContain('“Ticket 4418: email not delivered”');
    expect(text).toContain(link);
    expect(html).toContain(`href="${link}"`);
  });
});
