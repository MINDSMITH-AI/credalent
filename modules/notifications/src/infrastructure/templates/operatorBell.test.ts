import { describe, expect, it } from 'vitest';
import { operatorBellData } from '../../domain/email.ts';
import { renderOperatorBell } from './operatorBell.ts';

// AIV-P2-231: what waits for an operator. Its data holds counts, enum values and one link, so it can name nobody.
const ctx = { locale: 'en' as const, origin: 'https://credalent.example', synthetic: false };
const link = 'https://credalent.example/ops';

describe('the emails to operators', () => {
  it('say how many of each kind, what could not be read, and link to the console once', async () => {
    const email = await renderOperatorBell(
      'operator-summary',
      {
        counts: [
          { what: 'support', count: 2 },
          { what: 'listing', count: 1 },
          { what: 'joined', count: 1 },
        ],
        failed: ['skills'],
        link,
      },
      ctx,
    );
    expect(email.html.match(/<a href="[^"]*\/ops"/g)).toHaveLength(1);
    expect(`${email.subject}\n\n${email.text}`).toMatchInlineSnapshot(`
      "Your Credalent operations summary

      Your Credalent operations summary

      - 2 support requests are open for you
      - 1 job listing is flagged
      - 1 person joined the team
      - Proposed skills could not be read

      Open Credalent operations:
      https://credalent.example/ops

      --
      You get this because you are on the Credalent operator team. You can turn these emails off in the bell in Credalent operations.
      Privacy: https://credalent.example/privacy"
    `);
  });
  it('for one thing that waits, says only its kind', async () => {
    const email = await renderOperatorBell(
      'operator-waiting',
      { counts: [{ what: 'approval', count: 1 }], failed: [], link },
      ctx,
    );
    expect(email.subject).toBe('Something in Credalent operations waits for you');
    expect(email.text).toContain('- 1 workspace waits for approval');
  });
  it('take no name, number or text', () => {
    const data = { counts: [{ what: 'approval', count: 1 }], failed: [], link };
    expect(operatorBellData.safeParse(data).success).toBe(true);
    for (const more of [
      { company: 'Demo Hiring Co' },
      { counts: [{ what: 'CR-1048', count: 1 }] },
      { failed: ['Sara'] },
    ])
      expect(operatorBellData.safeParse({ ...data, ...more }).success).toBe(false);
  });
});
