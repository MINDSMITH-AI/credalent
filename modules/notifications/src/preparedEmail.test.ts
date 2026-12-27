import { randomBytes } from 'node:crypto';
import type { Tx } from '@credalent/db';
import { describe, expect, it } from 'vitest';
import { queuePrepared } from './application/emails.ts';
import type { MessageRow, SealedEmail } from './application/emails.ts';
import { createNotifications } from './composition.ts';
import { createSealer } from './infrastructure/seal.ts';

// AIV-P2-211: one invitation email rendered by the web app, filled in by the worker for each person. Synthetic cast.
const encryptionKey = randomBytes(32).toString('base64');
const sealer = createSealer(encryptionKey);
const ctx = { tx: {} as Tx, workspaceId: 'w1' };
const cause = '0190d4a2-0000-7000-8000-000000000001';
const sender = { name: 'Ayesha Perera', shortName: 'Ayesha', email: 'ayesha@example.com', workspace: 'Gulf' };
const prepared = () =>
  createNotifications({ encryptionKey, origin: 'https://credalent.example', synthetic: true }).prepareEmail(ctx, {
    template: 'member-invitation',
    sender,
    data: (token) => ({
      role: 'recruiter',
      scope: null,
      expiresAt: new Date('2026-12-08T10:00:00Z'),
      link: `https://credalent.example/invite?token=${token}`,
    }),
  });
const ports = () => {
  const rows: MessageRow[] = [];
  return {
    rows,
    ...sealer,
    insert: async (_tx: Tx, row: MessageRow) => void rows.push(row),
    publishQueued: async () => {},
    newId: () => 'm1',
    now: () => new Date('2026-12-01T10:00:00Z'),
  };
};

describe('an email prepared for many people', () => {
  it('gives each person their own link and address, in the HTML and the text, and nothing of the placeholder', async () => {
    const sealed = await prepared();
    const p = ports();
    for (const [to, token] of [
      ['hala@example.com', 'w1.first$&'],
      ['omar@example.com', 'w1.second'],
    ] as const)
      await queuePrepared(p, ctx, { sealed, to, causedBy: cause, token });
    const [hala, omar] = p.rows.map((row) => ({ row, email: sealer.open<SealedEmail>(row.sealed) }));
    expect(hala?.row).toMatchObject({
      template: 'member-invitation',
      status: 'queued',
      causedBy: cause,
      workspaceId: 'w1',
    });
    expect(hala?.email).toMatchObject({ to: 'hala@example.com', replyTo: sender });
    expect(hala?.email.text).toContain('https://credalent.example/invite?token=w1.first$&');
    expect(omar?.email).toMatchObject({ to: 'omar@example.com' });
    for (const body of [omar?.email.html, omar?.email.text]) {
      expect(body).toContain('https://credalent.example/invite?token=w1.second');
      expect(body?.match(/token=/g)?.length).toBe(body?.match(/token=w1\.second/g)?.length);
    }
    expect(Object.keys(omar?.email ?? {}).toSorted()).toEqual(['html', 'replyTo', 'subject', 'text', 'to']);
  });

  it('is sealed, and refuses an address or a cause that is not whole before anything is written', async () => {
    const sealed = await prepared();
    expect(sealed).not.toContain('Ayesha');
    const p = ports();
    const input = { sealed, to: 'hala@example.com', causedBy: cause, token: 't' };
    await expect(queuePrepared(p, ctx, { ...input, to: 'hala@' })).rejects.toThrow();
    await expect(queuePrepared(p, ctx, { ...input, causedBy: 'nobody' })).rejects.toThrow();
    expect(p.rows).toEqual([]);
  });
});
