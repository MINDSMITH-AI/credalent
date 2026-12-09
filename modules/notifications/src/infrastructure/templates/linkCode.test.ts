import { describe, expect, it } from 'vitest';
import { credalentSender, linkCodeData } from '../../domain/email.ts';
import { renderEmail } from './render.ts';

// AIV-P1-409: the code a different account types to add an answered request. Synthetic values only.
const ctx = { locale: 'en' as const, timeZone: 'Asia/Dubai', origin: 'https://credalent.example', synthetic: false };
const deleteUrl = 'https://credalent.example/l/delete/abc';

describe('link-code template', () => {
  it('carries the code in the body only, with no link but the footer ones', async () => {
    const { subject, text, html } = await renderEmail(
      'link-code',
      { code: '042917', deleteUrl },
      { ...ctx, sender: credalentSender('Credalent') },
    );
    expect(subject).toBe('Your Credalent code');
    expect(text).toContain('*042917*');
    expect(html).toContain('042917');
    expect(text.match(/https?:\/\/\S+/g)).toEqual(['https://credalent.example/privacy', deleteUrl]);
  });

  it('refuses anything but six digits', () => {
    for (const code of ['42917', '0429170', 'abcdef'])
      expect(linkCodeData.safeParse({ code, deleteUrl }).success).toBe(false);
  });
});
