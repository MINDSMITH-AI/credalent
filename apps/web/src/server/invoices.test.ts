import type { InvoiceEmail } from '@credalent/billing';
import type { createInvoices } from '@credalent/billing/composition';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { documentFixture } from '@/features/ops/domain/invoices.fixture.ts';
import { getInvoices } from './invoices';

// AIV-P5-051: how an invoice's email is queued and taken back. The use cases run on PostgreSQL in tests/integration.
const queueEmail = vi.fn();
const cancelQueued = vi.fn();
const outbound = vi.hoisted(() => ({ on: true }));
const built = vi.hoisted(() => ({ ports: undefined as unknown }));
vi.mock('./db', () => ({ getDb: () => ({}) }));
vi.mock('@credalent/audit/composition', () => ({ createAudit: () => ({}) }));
vi.mock('@credalent/billing/composition', () => ({
  createInvoices: (_db: unknown, _audit: unknown, ports: unknown) => {
    built.ports = ports;
    return {};
  },
}));
vi.mock('./notifications', () => ({
  getNotifications: () => (outbound.on ? { notifications: { queueEmail, cancelQueued } } : null),
}));

const tx = {} as never;
const ports = () => {
  getInvoices();
  return built.ports as Parameters<typeof createInvoices>[2];
};
const document = documentFixture({ creditedMinor: 25_200, credited: 'part' });
const email = (change: Partial<InvoiceEmail>): InvoiceEmail => {
  if (!document.buyer) throw new Error('the fixture has a buyer');
  return { kind: 'reminder', document, pdf: new Uint8Array([1]), to: document.buyer, causedBy: 'k', ...change };
};

beforeEach(() => {
  outbound.on = true;
  queueEmail.mockReset();
  cancelQueued.mockReset();
});

describe('an invoice’s email', () => {
  // SAFETY: mutation check: `notBefore` not passed on -> this test failed
  // SAFETY: mutation check: the cancelQueued answer ignored -> this test failed
  it('waits out the undo window it was given, and is found again by what caused it', async () => {
    const notBefore = new Date('2026-12-11T08:00:30Z');
    await ports().queueEmail(tx, 'w', email({ kind: 'invoice', notBefore }));
    expect(queueEmail).toHaveBeenCalledWith(
      { tx, workspaceId: 'w' },
      expect.objectContaining({ to: 'finance@gulftalent.example.com', causedBy: 'k', notBefore }),
    );
    cancelQueued.mockResolvedValue(false);
    expect(await ports().cancelEmail(tx, 'w', 'k')).toBe(false);
    expect(cancelQueued).toHaveBeenCalledWith({ tx, workspaceId: 'w' }, 'k');
  });

  // SAFETY: mutation check: `creditedMinor` not taken off the total -> this test failed
  it('asks for what is left after a credit note, never the full total', async () => {
    await ports().queueEmail(tx, 'w', email({}));
    expect(queueEmail.mock.calls[0]?.[1]).toMatchObject({
      data: { total: { amountMinor: 168_000, currency: 'AED' }, creditedMinor: 25_200 },
    });
  });

  it('queues nothing where sending is off, so an undo has nothing to take back', async () => {
    outbound.on = false;
    await ports().queueEmail(tx, 'w', email({}));
    expect(queueEmail).not.toHaveBeenCalled();
    expect(await ports().cancelEmail(tx, 'w', 'k')).toBe(true);
  });
});
