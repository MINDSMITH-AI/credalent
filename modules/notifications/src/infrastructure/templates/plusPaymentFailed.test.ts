import { describe, expect, it } from 'vitest';
import { credalentSender } from '../../domain/email.ts';
import { renderEmail } from './render.ts';

// AIV-P4-005: a Plus renewal that failed. Synthetic values only.
const link = 'https://credalent.example/candidates/plus/checkout';

describe('plus-payment-failed template', () => {
  it('asks for another card, and carries no link but the page to pay on and the footer’s', async () => {
    const { subject, text, html } = await renderEmail(
      'plus-payment-failed',
      { link },
      {
        locale: 'en',
        timeZone: 'Asia/Dubai',
        origin: 'https://credalent.example',
        synthetic: false,
        sender: credalentSender('Credalent'),
      },
    );
    expect(subject).toBe('We could not renew Credalent Plus');
    expect(text).toContain('Plus stops at the end of the month you have paid for');
    expect(text).toContain('Update your card by paying with another one.');
    expect(html).toContain(link);
    expect(text.match(/https?:\/\/\S+/g)).toEqual([link, 'https://credalent.example/privacy']);
  });
});
