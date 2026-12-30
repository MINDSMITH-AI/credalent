import { describe, expect, it } from 'vitest';
import { createOutlookWebhookSecret } from './outlookVault.ts';

// AIV-P2-175: what proves a Graph notification.
describe('the clientState', () => {
  const secret = createOutlookWebhookSecret(Buffer.alloc(32, 9).toString('base64'));
  const good = secret.of('w1', 'j1');

  // SAFETY: mutation check: made `matches` answer true -> this test failed
  it('matches its own workspace and job only, under its own key', () => {
    expect(secret.matches('w1', 'j1', good)).toBe(true);
    const others = [secret.of('w1', 'j2'), secret.of('w2', 'j1'), `${good}x`, '', good.slice(1)];
    for (const other of others) expect(secret.matches('w1', 'j1', other)).toBe(false);
    expect(createOutlookWebhookSecret(Buffer.alloc(32, 8).toString('base64')).matches('w1', 'j1', good)).toBe(false);
  });
});
