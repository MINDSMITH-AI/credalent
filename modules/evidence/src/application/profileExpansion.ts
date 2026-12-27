import type { Tx } from '@credalent/db';
import type { WorkspaceContext } from '@credalent/workspaces';
import {
  chooseProfileRepositories,
  PROFILE_REPOSITORY_CAP,
  type ProfileExpansionStatus,
  type RepositoryReadStatus,
} from '../domain/repository.ts';
import type { Ports } from './evidence.ts';
import { candidateAccess } from './reach.ts';
import type { LinkFailure, LinkReadStatus, LinkVia } from '../domain/link.ts';
import type { LinkReadStore } from './linkRead.ts';
import type { GitHubPort, RepositoryReadStore, RequestRepositoryReadInput } from './repositoryRead.ts';

/**
 * A GitHub profile a CV links (AIV-P1-112). `login` is candidate personal data: it stays in the row, never in an event,
 * a log line or a span.
 */
export type ProfileExpansion = {
  workspaceId: string;
  id: string;
  candidateId: string;
  /** Lower case. */
  login: string;
  synthetic: boolean;
  status: ProfileExpansionStatus;
  /** Repository reads the expansion queued; null until it has run. */
  queued: number | null;
  /** Pending because the GitHub reader app is unavailable, not because of the profile (AIV-P1-259). */
  readerAppUnavailable: boolean;
};

/** Over one workspace-scoped transaction; every method filters by `workspaceId`. */
export type ProfileExpansionStore = {
  /** Inserts the pending expansion unless the candidate already has one for the login; true when inserted. */
  insertIfNew(expansion: ProfileExpansion): Promise<boolean>;
  find(workspaceId: string, id: string): Promise<ProfileExpansion | null>;
  /** The candidate's expansions, whatever their status. */
  listForCandidate(workspaceId: string, candidateId: string): Promise<ProfileExpansion[]>;
  /** Marks a pending expansion as waiting on the unavailable reader app; `settle` clears it. */
  markReaderAppUnavailable(workspaceId: string, id: string): Promise<void>;
  /** Sets the outcome only while pending; false when another delivery settled it first. */
  settle(
    workspaceId: string,
    id: string,
    status: Exclude<ProfileExpansionStatus, 'pending'>,
    queued: number,
  ): Promise<boolean>;
  /** Repository reads the candidate already has that came from a profile, whichever expansion queued them. */
  profileReads(workspaceId: string, candidateId: string): Promise<number>;
  /** Waits for, then holds until commit, the candidate's lock, so expansions of one candidate run one at a time. */
  lockCandidate(workspaceId: string, candidateId: string): Promise<void>;
};

export type ExpansionQueuePorts = {
  profileStoreFor(tx: Tx): ProfileExpansionStore;
  /** Writes `GitHubProfileExpandRequested.v1` to the outbox in `tx`. */
  publishExpandRequested(tx: Tx, expansion: ProfileExpansion, occurredAt: Date): Promise<void>;
  newId(): string;
  now(): Date;
};

/** Stores a pending expansion and queues it, once per candidate and login: a second request queues nothing. */
export async function queueProfileExpansion(
  ports: ExpansionQueuePorts,
  tx: Tx,
  workspaceId: string,
  input: { candidateId: string; login: string; synthetic: boolean },
): Promise<boolean> {
  const expansion: ProfileExpansion = {
    ...input,
    workspaceId,
    id: ports.newId(),
    status: 'pending',
    queued: null,
    readerAppUnavailable: false,
  };
  if (!(await ports.profileStoreFor(tx).insertIfNew(expansion))) return false;
  await ports.publishExpandRequested(tx, expansion, ports.now());
  return true;
}

export type ExpandPorts = Pick<ExpansionQueuePorts, 'profileStoreFor'> & {
  github: Pick<GitHubPort, 'user' | 'ownedRepositories'>;
  /** `queueRepositoryRead` as the system, in `tx`: `queued` is false for a repository the candidate already has. */
  queueRead(tx: Tx, workspaceId: string, input: RequestRepositoryReadInput): Promise<{ queued: boolean }>;
  /** The skills the approved rubrics of the candidate's jobs name, canonical. */
  wantedSkills(tx: Tx, workspaceId: string, candidateId: string): Promise<ReadonlySet<string>>;
};

/**
 * The worker job `evidence.github.profile-expand`: queues an ordinary repository read for the profile's best own public
 * repositories, the most relevant to the candidate's jobs first, only for a person (an organisation's repositories are not the candidate's). No login
 * and no emails go with a read: a profile in a CV is the candidate's own unverified statement, so it never lifts the
 * authorship cap. A repository the candidate already has a read of is skipped and the next takes its slot. Throws
 * GitHubRateLimited before writing anything. Returns null when another delivery already settled it.
 */
// shortcut: a duplicate merge (AIV-P1-018) does not move a pending expansion to the surviving person, so it queues reads
// on the merged-away record; move `profile_expansion` rows in `mergeRecords` if pilot merges happen while one is pending.
export async function expandProfile(
  ports: ExpandPorts,
  tx: Tx,
  workspaceId: string,
  expansionId: string,
): Promise<{ status: Exclude<ProfileExpansionStatus, 'pending'>; queued: number; candidateId: string } | null> {
  const store = ports.profileStoreFor(tx);
  const first = await store.find(workspaceId, expansionId);
  if (first?.status !== 'pending') return null;
  // Both profiles of one CV run at once on the worker; the 2-repository cap counts what the other committed.
  await store.lockCandidate(workspaceId, first.candidateId);
  const found = await store.find(workspaceId, expansionId);
  if (found?.status !== 'pending') return null;
  const { candidateId, login, synthetic } = found;
  const settle = async (status: 'expanded' | 'not_expandable', queued: number) =>
    (await store.settle(workspaceId, expansionId, status, queued)) ? { status, queued, candidateId } : null;

  // The candidate's other profile may have used the room already: no GitHub call is spent on this one.
  const room = PROFILE_REPOSITORY_CAP - (await store.profileReads(workspaceId, candidateId));
  if (room <= 0) return settle('expanded', 0);
  if ((await ports.github.user(login))?.type !== 'User') return settle('not_expandable', 0);
  // shortcut: chosen once per profile, so a job applied to later or a rubric approved later does not choose again.
  const wanted = await ports.wantedSkills(tx, workspaceId, candidateId);
  const names = chooseProfileRepositories(await ports.github.ownedRepositories(login), wanted);
  let queued = 0;
  for (const name of names) {
    if (queued >= room) break;
    const read = await ports.queueRead(tx, workspaceId, {
      candidateId,
      url: `https://github.com/${login}/${name}`,
      githubLogin: null,
      emails: [],
      synthetic,
      via: 'cv_profile',
    });
    if (read.queued) queued++;
  }
  return settle('expanded', queued);
}

/**
 * A GitHub profile a CV lists that could not be read (AIV-P1-179): a claim with nothing to inspect. It is never a
 * source, never reaches assessment and carries no strength or level, so it counts zero (AGENTS.md 1.6).
 */
export type ListedProfileClaim = { id: string; login: string };

/** The expansions settled `not_expandable`, each a listed-profile claim; `pending` and `expanded` are none. */
export const listedProfileClaims = (expansions: readonly ProfileExpansion[]): ListedProfileClaim[] =>
  expansions.filter((e) => e.status === 'not_expandable').map(({ id, login }) => ({ id, login }));

/**
 * A listed profile as the candidate's profile page shows it (AIV-P1-256): one that could not be read, or one not read
 * yet (`pending`), so a read that never ran is not silent. An `expanded` one shows as its repositories instead.
 */
export type ListedProfile = ListedProfileClaim & {
  status: Exclude<ProfileExpansionStatus, 'expanded'>;
  /** Pending because Credalent's GitHub access is unavailable: says nothing about the candidate (AIV-P1-259). */
  readerAppUnavailable: boolean;
};

/** Every expansion but the `expanded` ones, with its state. An evidence request still asks only for `listedProfileClaims`. */
export const listedProfiles = (expansions: readonly ProfileExpansion[]): ListedProfile[] =>
  expansions.flatMap(({ id, login, status, readerAppUnavailable }) =>
    status === 'expanded'
      ? []
      : [{ id, login, status, readerAppUnavailable: status === 'pending' && readerAppUnavailable }],
  );

/**
 * A link Credalent reads or read for the candidate (AIV-P1-469): a GitHub repository by its commits, any other link by
 * the guarded link reader (a CV's own work links too, AIV-P1-470), with the read's own status. The URL is candidate personal data, for the profile page only.
 */
export type WorkLinkRead = { sourceId: string; url: string } & (
  | { kind: 'repository'; status: RepositoryReadStatus }
  | {
      kind: 'link';
      status: LinkReadStatus;
      /** `cv`: a work link written in the CV (AIV-P1-470). */
      via: LinkVia | null;
      /** Why a `not_reachable` read could not be read: "Link listed, could not be read: {reason}". */
      failure: LinkFailure | null;
    }
);

export function listedProfileUseCases(
  ports: Pick<ExpansionQueuePorts, 'profileStoreFor'> &
    Pick<Ports, 'authorize' | 'candidateJob' | 'peopleInReach' | 'storeFor'> & {
      readStoreFor(tx: Tx): Pick<RepositoryReadStore, 'listReaderAppUnavailable' | 'listForCandidate'>;
      linkStoreFor(tx: Tx): Pick<LinkReadStore, 'listForCandidate'>;
    },
) {
  const access = candidateAccess(ports);
  return {
    // A listed profile comes from the CV, so it is the person's own proof, whatever job asks.
    async listListedProfiles(ctx: WorkspaceContext, candidateId: string, jobId: string) {
      await ports.authorize(ctx, 'candidate.view', (await ports.candidateJob(ctx, candidateId, jobId)) ?? undefined);
      return listedProfiles(await ports.profileStoreFor(ctx.tx).listForCandidate(ctx.workspaceId, candidateId));
    },

    /** Repositories not read yet because Credalent's GitHub access is unavailable (AIV-P1-259); never a score input. */
    async listUnavailableRepositoryReads(ctx: WorkspaceContext, candidateId: string, jobId: string) {
      await ports.authorize(ctx, 'candidate.view', (await ports.candidateJob(ctx, candidateId, jobId)) ?? undefined);
      // Repository reads come from the CV, the application or a recruiter, never from a request's answer (an answer's
      // link is a link read): the person's own, whatever job asks.
      return ports.readStoreFor(ctx.tx).listReaderAppUnavailable(ctx.workspaceId, candidateId);
    },

    /** Every repository and link read of the candidate (AIV-P1-469), repositories first; never a score input. */
    async listWorkLinks(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<WorkLinkRead[]> {
      await ports.authorize(ctx, 'candidate.view', (await ports.candidateJob(ctx, candidateId, jobId)) ?? undefined);
      // SAFETY: a link the candidate sent in answer to another job's evidence request is not shown to a recruiter in a
      // group who does not see that job (ADR-029 point 11); the CV's links and repositories are the person's own.
      const hidden = await access.otherJobSources(ctx, [candidateId]);
      const shown = <T extends { sourceId: string }>(reads: T[]) => reads.filter((r) => !hidden.has(r.sourceId));
      const repositories = shown(await ports.readStoreFor(ctx.tx).listForCandidate(ctx.workspaceId, candidateId));
      const links = shown(await ports.linkStoreFor(ctx.tx).listForCandidate(ctx.workspaceId, candidateId));
      return [
        ...repositories.map((r) => ({ ...r, kind: 'repository' as const })),
        ...links.map((l) => ({ ...l, kind: 'link' as const })),
      ];
    },
  };
}
