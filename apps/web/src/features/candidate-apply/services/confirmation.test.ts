import type { WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, expect, it, vi } from 'vitest';
import { confirmApplication } from './confirmation.ts';

const outbound = vi.hoisted(() => ({ on: true, queueEmail: vi.fn(async () => ({ messageId: 'm' })) }));
vi.mock('@/server/notifications', () => ({
  getNotifications: () =>
    outbound.on
      ? {
          origin: 'https://credalent.example',
          notifications: {
            queueEmail: outbound.queueEmail,
            deleteUrl: (w: string, c: string) => `https://credalent.example/l/delete/${w}.${c}`,
          },
        }
      : null,
}));
beforeEach(() => {
  outbound.on = true;
  outbound.queueEmail.mockClear();
});

const ctx = { workspaceId: 'w1' } as WorkspaceContext;
const target = { title: 'Senior AI Engineer', descriptor: 'A BNPL fintech', competencyCount: 6 };
const send = (to: string) => confirmApplication(ctx, target, { applicationId: 'a1', personId: 'p1', to });

it('names the job, its public descriptor and My applications, caused by the application', async () => {
  await send('priya.nair@example.com');
  expect(outbound.queueEmail).toHaveBeenCalledWith(
    ctx,
    expect.objectContaining({
      template: 'application-received',
      to: 'priya.nair@example.com',
      causedBy: 'a1',
      sender: { name: 'Credalent', shortName: 'Credalent', email: null, workspace: 'A BNPL fintech' },
      data: expect.objectContaining({ competencies: 'six', link: 'https://credalent.example/candidates/me' }),
    }),
  );
});

// SAFETY: mutation check: removed confirmationAllowed from confirmApplication -> this test failed
it('one address gets at most 3 an hour, however it is typed; another address is unaffected', async () => {
  for (const to of ['v@example.com', 'V@example.com', ' v@example.com', 'v@example.com', 'v@EXAMPLE.com'])
    await send(to);
  expect(outbound.queueEmail).toHaveBeenCalledTimes(3);
  await send('other@example.com');
  expect(outbound.queueEmail).toHaveBeenCalledTimes(4);
});

it('queues nothing where sending is off', async () => {
  outbound.on = false;
  await send('off@example.com');
  expect(outbound.queueEmail).not.toHaveBeenCalled();
});
