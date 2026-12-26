import { describe, expect, it } from 'vitest';
import { needsYouData } from '../../domain/email.ts';
import { renderNeedsYou } from './needsYou.ts';

// AIV-P2-183: the one "something needs you" email. Its data holds enum values and a link of opaque ids only.
const ctx = {
  locale: 'en' as const,
  origin: 'https://credalent.example',
  synthetic: false,
  workspace: 'Gulf <Talent>',
};
const link = 'https://credalent.example/app/notifications';

describe('the needs-you email', () => {
  it('lists the kinds of thing, with one button, a fixed subject and escaped text', async () => {
    const email = await renderNeedsYou({ what: ['proof_answered', 'scorecard_due'], link }, ctx);
    expect(email.subject).toBe('Something in Credalent needs you');
    expect(email.html.match(/<a href="[^"]*\/app\//g)).toHaveLength(1);
    expect(email.html).toContain('Gulf &lt;Talent&gt;');
    expect(email.text).toMatchInlineSnapshot(`
      "Something in Credalent needs you

      - A candidate sent evidence
      - A scorecard is due

      Open Credalent:
      https://credalent.example/app/notifications

      --
      You get this because you are a member of Gulf <Talent>. You choose these emails on the Notifications page.
      Privacy: https://credalent.example/privacy"
    `);
    expect(email.html).toMatchSnapshot();
  });
  it('for a support reply says only that support replied', async () => {
    const email = await renderNeedsYou({ what: ['support_reply'], link: `${link}?x` }, ctx);
    expect(email.subject).toBe('Support replied to you');
    expect(email.text).not.toContain('- ');
  });
  it('takes no free text: an unknown kind or an extra field is refused', () => {
    expect(needsYouData.safeParse({ what: ['Sara Al Qahtani'], link }).success).toBe(false);
    expect(needsYouData.safeParse({ what: ['support_reply'], link, name: 'Sara' }).success).toBe(false);
    expect(needsYouData.safeParse({ what: [], link }).success).toBe(false);
  });
});
