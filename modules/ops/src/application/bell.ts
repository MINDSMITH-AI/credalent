import type { NewPlatformEntry } from '@credalent/audit';
import {
  approvalItems,
  emailNow,
  entryItems,
  evaluationItems,
  listingItems,
  needsKindsFor,
  newsActions,
  newsKindsFor,
  newsSince,
  ownEmail,
  secondOkItems,
  skillItems,
  summaryDay,
  supportItems,
  trialItems,
  type BellEntry,
  type BellListing,
  type BellRequest,
  type BellSupport,
  type BellWorkspace,
  type NeedsItem,
  type NeedsKind,
  type NewsItem,
  type NewsKind,
  type NewsWhat,
  type Viewer,
} from '../domain/bell.ts';
import { OperatorError } from '../domain/operators.ts';
import type { TeamMember } from './operators.ts';

/** Where the bell's items come from, each through its own module's contract (ADR-012 point 6), wired by the app. */
export type BellSources = {
  workspaces(): Promise<BellWorkspace[]>;
  requests(): Promise<BellRequest[]>;
  support(): Promise<BellSupport[]>;
  listings(): Promise<BellListing[]>;
  skills(): Promise<{ count: number; oldest: Date | null }>;
  evaluations(): Promise<{ finishedAt: Date | null }[]>;
  entries(actions: string[], since: Date): Promise<BellEntry[]>;
};

export type BellPorts = {
  sources: BellSources;
  /** False while the billing screens are hidden (the pilot). */
  billing: boolean;
  /** A source that could not be read; the item list says so too. */
  onFailed(kind: NeedsKind | NewsKind, error: unknown): void;
  now(): Date;
};

/** What was found, and the kinds that could not be read: those are never "nothing". */
export type Found<Item, Kind> = { items: Item[]; failed: Kind[] };

const once = <T>(read: () => Promise<T>) => {
  let reading: Promise<T> | undefined;
  return () => (reading ??= read());
};

/** One reading of the sources: each is read once at most, whoever asks and however often. */
export function readBell({ sources, billing, onFailed, now }: BellPorts) {
  const workspaces = once(sources.workspaces);
  const requests = once(sources.requests);
  const support = once(sources.support);
  const listings = once(sources.listings);
  const skills = once(sources.skills);
  const evaluations = once(sources.evaluations);
  const at = now();
  const entries = new Map<string, () => Promise<BellEntry[]>>();

  /** One kind after another: the bell takes one connection of the app's few at a time. */
  async function gather<Item, Kind extends NeedsKind | NewsKind>(
    kinds: readonly Kind[],
    read: Record<Kind, () => Promise<Item[]>>,
  ): Promise<Found<Item, Kind>> {
    const found: Found<Item, Kind> = { items: [], failed: [] };
    for (const kind of kinds)
      try {
        found.items.push(...(await read[kind]()));
      } catch (error) {
        onFailed(kind, error);
        found.failed.push(kind);
      }
    return found;
  }

  return {
    workspaces,
    /** What needs this person, of the kinds their role is told of and `only` names. */
    needsYou: (
      viewer: Viewer,
      { only, orNearDue }: { only?: readonly NeedsKind[]; orNearDue?: boolean } = {},
    ): Promise<Found<NeedsItem, NeedsKind>> =>
      gather(
        needsKindsFor(viewer.role).filter((kind) => !only || only.includes(kind)),
        {
          approval: async () => approvalItems(await workspaces()),
          second_ok: async () => secondOkItems(await requests(), viewer),
          support: async () => supportItems(await support(), viewer, at, orNearDue),
          listing: async () => listingItems(await listings()),
          skills: async () => skillItems(await skills()),
        },
      ),
    /** The last 30 days for this person, newest first. */
    async goodToKnow(viewer: Viewer): Promise<Found<NewsItem, NewsKind>> {
      const kinds = newsKindsFor(viewer.role, billing);
      const actions = newsActions(kinds);
      const key = actions.join();
      const fromLog = entries.get(key) ?? once(() => sources.entries(actions, newsSince(at)));
      entries.set(key, fromLog);
      const logged = (kind: NewsKind) => async () => entryItems(await fromLog(), [kind], viewer);
      const { items, failed } = await gather(kinds, {
        subscription: logged('subscription'),
        plus: logged('plus'),
        master_data: logged('master_data'),
        team: logged('team'),
        support_access: logged('support_access'),
        trial: async () => trialItems(await workspaces(), at),
        evaluation: async () => evaluationItems(await evaluations(), at),
      });
      return { items: items.toSorted((a, b) => b.at.getTime() - a.at.getTime()), failed };
    },
  };
}

/** One operator's own bell: when they last opened it and whether they want the email. */
export type BellSettings = { seenAt: Date | null; email: boolean };

export type BellStore = {
  get(userId: string): Promise<BellSettings | null>;
  all(): Promise<(BellSettings & { userId: string })[]>;
  /** Writes the given fields of the person's row, making it when there is none. */
  save(userId: string, fields: Partial<BellSettings>): Promise<void>;
  /** The person's team row id, locked for the change, and their switch as it is now. */
  forChange(userId: string): Promise<{ operatorId: string; email: boolean } | null>;
  recordPlatform(entry: NewPlatformEntry): Promise<void>;
};

export function bellUseCases({
  inTransaction,
}: {
  inTransaction<T>(work: (store: BellStore) => Promise<T>): Promise<T>;
}) {
  return {
    /**
     * Opens the bell: answers the settings as they were, so what came since is new, then notes `readAt`, when its reading
     * began: what arrives during it was not shown. Null when a source could not be read, and nothing is noted: what was
     * not shown stays new and still gets its email. Not audited.
     */
    open: (userId: string, readAt: Date | null): Promise<BellSettings> =>
      inTransaction(async (store) => {
        const before = await store.get(userId);
        if (readAt) await store.save(userId, { seenAt: readAt });
        return before ?? { seenAt: null, email: true };
      }),
    all: () => inTransaction((store) => store.all()),
    /** The person's own email switch, audited `operator.changed` by their team row's id; unchanged writes nothing. */
    setEmail: (userId: string, email: boolean): Promise<void> =>
      inTransaction(async (store) => {
        const found = await store.forChange(userId);
        if (!found) throw new OperatorError('not_found');
        if (found.email === email) return;
        await store.save(userId, { email });
        await store.recordPlatform({
          actorId: userId,
          action: 'operator.changed',
          subject: { type: 'operator', id: found.operatorId },
          before: { operatorEmails: found.email },
          after: { operatorEmails: email },
        });
      }),
  };
}

/** What an email to an operator says: how many of each kind, and what could not be read. Never who or which. */
export type BellCounts = {
  counts: {
    what: 'approval' | 'second_ok' | 'support_due' | 'support' | 'listing' | 'skills' | NewsWhat;
    count: number;
  }[];
  failed: (NeedsKind | NewsKind)[];
};

export type BellMail = {
  /** Which of these items this address was already emailed about by itself. */
  told(to: string, itemIds: string[]): Promise<ReadonlySet<string>>;
  /** Queues one email; false when this address already has this one (the unique index). */
  waiting(to: string, itemId: string, data: BellCounts): Promise<boolean>;
  summary(to: string, day: string, data: BellCounts): Promise<boolean>;
};

const AT_ONCE: readonly NeedsKind[] = ['approval', 'second_ok', 'support'];
const SUMMED: readonly NeedsKind[] = ['support', 'listing', 'skills'];
const WORDS = { approval: 'approval', second_ok: 'second_ok', support: 'support_due' } as const;

/**
 * The worker's sweep (AIV-P2-231): one email per operator for an item that waited 30 minutes with the bell unopened, and
 * one summary at 09:00. Each person's role is the team's at this moment, and the bell's own rules pick the items. Nothing
 * at all where `outbound` is off. Counts only come back (AGENTS.md 1.2).
 */
export function bellEmailSweep({
  outbound,
  team,
  settings,
  mail,
  onRecipientFailed,
  ...bell
}: BellPorts & {
  outbound: boolean;
  /** Everyone whose role is in force now: not paused, not past their last day (`OperatorTeamContract.inForce`). */
  team(): Promise<Pick<TeamMember, 'email' | 'userId' | 'role'>[]>;
  settings(): Promise<(BellSettings & { userId: string })[]>;
  mail: BellMail;
  onRecipientFailed(error: unknown): void;
}) {
  return async function sweep(): Promise<{ queued: number; failed: number }> {
    const swept = { queued: 0, failed: 0 };
    if (!outbound) return swept;
    const at = bell.now();
    const own = new Map((await settings()).map((s) => [s.userId, s]));
    const read = readBell(bell);
    const day = summaryDay(at);

    const tell = async ({ email: to, userId, role }: Pick<TeamMember, 'email' | 'userId' | 'role'>) => {
      const { seenAt, email } = (userId && own.get(userId)) || { seenAt: null, email: true };
      if (!email) return;
      const viewer: Viewer = { userId, role };
      const due = (await read.needsYou(viewer, { only: AT_ONCE, orNearDue: true })).items.filter((item) =>
        emailNow(item, seenAt, at),
      );
      const told = await mail.told(
        to,
        due.map((item) => item.id),
      );
      for (const { id, kind } of due) {
        if (told.has(id)) continue;
        const what = WORDS[kind as keyof typeof WORDS];
        if (await mail.waiting(to, id, { counts: [{ what, count: 1 }], failed: [] })) swept.queued++;
      }
      if (!day) return;
      const needs = await read.needsYou(viewer, { only: SUMMED });
      const news = await read.goodToKnow(viewer);
      // An urgent item nobody has seen has its own email, sent or about to be.
      const emailed = await mail.told(
        to,
        needs.items.flatMap((item) => (item.urgentAt ? [item.id] : [])),
      );
      const counts = new Map<BellCounts['counts'][number]['what'], number>();
      const add = (what: BellCounts['counts'][number]['what'], count: number) =>
        counts.set(what, (counts.get(what) ?? 0) + count);
      for (const item of needs.items)
        if (!emailed.has(item.id) && !ownEmail(item, seenAt, at))
          add(item.kind as 'support' | 'listing' | 'skills', item.count);
      for (const { what, at: happened } of news.items) if (seenAt === null || happened > seenAt) add(what, 1);
      const failed = [...needs.failed, ...news.failed];
      if (!counts.size && !failed.length) return;
      const data = { counts: [...counts].map(([what, count]) => ({ what, count })), failed };
      if (await mail.summary(to, day, data)) swept.queued++;
    };

    for (const person of await team())
      try {
        await tell(person);
      } catch (error) {
        onRecipientFailed(error);
        swept.failed++;
      }
    return swept;
  };
}
