import type { AuditContract } from '@credalent/audit';
import {
  DECLINE_NOTE_MIN,
  ROLE_REQUEST_RETENTION_DAYS,
  RoleRequestError,
  type NewRoleRequest,
  type RoleRequestRecord,
  type RoleRequestStatus,
} from '../domain/roleRequests.ts';

/** The platform entry's actor where the clock, not a person, made the change: the nil UUID. */
// shortcut: the audit page shows it as "Name not set"; label it when a second system action is logged there.
const CLOCK = '00000000-0000-0000-0000-000000000000';

export interface RoleRequestStore {
  /** Stores nothing when the same request is already open. */
  add(request: NewRoleRequest & { receivedAt: Date }): Promise<void>;
  counts(): Promise<Record<RoleRequestStatus, number>>;
  page(status: RoleRequestStatus, offset: number, limit: number): Promise<RoleRequestRecord[]>;
  /** One guarded update of an open request; false when it is not open. */
  close(id: string, status: 'handled' | 'declined', decidedBy: string, decidedAt: Date): Promise<boolean>;
  deleteReceivedBefore(cutoff: Date): Promise<string[]>;
  recordPlatform: AuditContract['recordPlatform'];
}

type Ports = {
  inTransaction<T>(work: (store: RoleRequestStore) => Promise<T>): Promise<T>;
  now(): Date;
};

export function roleRequestUseCases({ inTransaction, now }: Ports) {
  const close = (id: string, status: 'handled' | 'declined', operatorId: string, note?: string) =>
    inTransaction(async (store) => {
      if (!(await store.close(id, status, operatorId, now()))) throw new RoleRequestError('not_open');
      await store.recordPlatform({
        actorId: operatorId,
        action: `role_request.${status}`,
        subject: { type: 'role_request', id },
        ...(note !== undefined && { note }),
      });
    });
  return {
    store: (request: NewRoleRequest) => inTransaction((store) => store.add({ ...request, receivedAt: now() })),
    list: (status: RoleRequestStatus, page: number, pageSize: number) =>
      inTransaction(async (store) => ({
        counts: await store.counts(),
        rows: await store.page(status, (page - 1) * pageSize, pageSize),
      })),
    markHandled: (id: string, operatorId: string) => close(id, 'handled', operatorId),
    async decline(id: string, operatorId: string, note: string) {
      if (note.trim().length < DECLINE_NOTE_MIN) throw new RoleRequestError('note_required');
      await close(id, 'declined', operatorId, note.trim());
    },
    /** The daily retention job: deletes requests older than the retention, each audited by its id only. */
    purge: () =>
      inTransaction(async (store) => {
        const cutoff = new Date(now().getTime() - ROLE_REQUEST_RETENTION_DAYS * 24 * 60 * 60_000);
        const ids = await store.deleteReceivedBefore(cutoff);
        for (const id of ids)
          await store.recordPlatform({
            actorId: CLOCK,
            action: 'role_request.expired',
            subject: { type: 'role_request', id },
          });
        return { expired: ids.length };
      }),
  };
}
