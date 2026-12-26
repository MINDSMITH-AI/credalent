// A candidate's notifications and email choices (AIV-P2-193). Every call runs in that account's own scoped transaction
// (`withCandidateAccount`); the account id comes from the candidate's session, never the browser.
import type { NotificationKind } from '../domain/inbox.ts';
import {
  DEFAULT_CHOICES,
  expired,
  type CandidateEvent,
  type CandidateSubject,
  type SwitchableSubject,
} from '../domain/candidate.ts';

export type CandidateNotification = {
  id: string;
  key: string;
  subject: CandidateSubject;
  kind: NotificationKind;
  applicationId: string | null;
  refId: string | null;
  version: string;
  /** True once a later version replaced the first one: an interview that moved. */
  changed: boolean;
  updatedAt: Date;
  seenAt: Date | null;
  /** An operator's wording for its rule (AIV-P2-192), in place of the app's title. */
  words: string | null;
};

export type CandidateStore = {
  /** Every row of the account, cleared ones too, newest first. */
  all(accountId: string): Promise<(CandidateNotification & { clearedAt: Date | null })[]>;
  /** Also lists the account for the retention pass; does nothing when the key is already there. */
  insert(accountId: string, event: CandidateEvent, at: Date, wordingId: string | null): Promise<void>;
  /** The automatic rule for this subject (AIV-P2-192). */
  rule(subject: CandidateSubject): Promise<{ enabled: boolean; wordingId: string | null; enabledAt: Date | null }>;
  renew(accountId: string, id: string, version: string, at: Date): Promise<void>;
  remove(accountId: string, ids: string[]): Promise<void>;
  setSeen(accountId: string, id: string | null, at: Date): Promise<void>;
  setCleared(accountId: string, id: string, at: Date | null): Promise<void>;
  choices(accountId: string): Promise<Partial<Record<SwitchableSubject, boolean>>>;
  setChoice(accountId: string, subject: SwitchableSubject, email: boolean, at: Date): Promise<void>;
  /** Deletes rows last changed before `before`, and the account's listing once none is left. */
  purge(accountId: string, before: Date): Promise<number>;
  erase(accountId: string): Promise<void>;
};

export function candidateInbox(store: CandidateStore, accountId: string, now: () => Date) {
  return {
    /**
     * Brings the rows up to what `events` says now: new ones are added, a changed one is new again, and one nothing
     * calls for any more (a proof already sent, a cancelled interview) goes.
     */
    async sync(events: readonly CandidateEvent[]): Promise<void> {
      const at = now();
      const rows = new Map((await store.all(accountId)).map((r) => [r.key, r]));
      for (const e of events) {
        const row = rows.get(e.key);
        rows.delete(e.key);
        if (row && row.version === e.version) continue;
        // A rule turned off adds nothing new and leaves what is there.
        const { enabled, wordingId, enabledAt } = await store.rule(e.subject);
        // SAFETY: mutation check: removed this line -> "a rule turned off adds no row" failed
        if (!enabled) continue;
        // Turned on again: nothing that happened while it was off. What still waits for them has no time and is listed.
        // SAFETY: mutation check: removed this line -> "a rule turned on again lists nothing that happened meanwhile" failed
        if (enabledAt && e.at && e.at < enabledAt) continue;
        if (!row) {
          if (!expired(e, at)) await store.insert(accountId, e, e.at ?? at, wordingId);
        } else await store.renew(accountId, row.id, e.version, at);
      }
      if (rows.size)
        await store.remove(
          accountId,
          [...rows.values()].map((r) => r.id),
        );
    },
    /** What is listed: everything not cleared. */
    list: async (): Promise<CandidateNotification[]> => (await store.all(accountId)).filter((r) => !r.clearedAt),
    markAllSeen: () => store.setSeen(accountId, null, now()),
    markSeen: (id: string) => store.setSeen(accountId, id, now()),
    clear: (id: string) => store.setCleared(accountId, id, now()),
    undoClear: (id: string) => store.setCleared(accountId, id, null),
    choices: async () => ({ ...DEFAULT_CHOICES, ...(await store.choices(accountId)) }),
    setChoice: (subject: SwitchableSubject, email: boolean) => store.setChoice(accountId, subject, email, now()),
    erase: () => store.erase(accountId),
  };
}
export type CandidateInbox = ReturnType<typeof candidateInbox>;
