import type { WorkspacePack } from '@credalent/decisions';

// AIV-P1-219: the Decision packs page, every pack the member may read across jobs. Opaque ids and counts only: no
// candidate name, score or contact detail reaches the browser (AGENTS.md 1.2, 1.9).

/** Where the pack's client links stand: none made, some still open, or every one expired or revoked. */
export type SharedState = { state: 'none' } | { state: 'active'; count: number } | { state: 'inactive' };

export type PacksListRow = {
  id: string;
  jobId: string;
  /** The job's title from the jobs contract. */
  job: string;
  name: string;
  members: number;
  /** ISO, shown in the viewer's time zone. */
  preparedAt: string;
  shared: SharedState;
  decided: boolean;
  /** Awaiting a decision, as the Value dashboard counts it: `isWaitingPack`. */
  waiting: boolean;
};

export const PACK_FILTERS = ['all', 'notShared', 'waiting', 'decided'] as const;
export type PackFilter = (typeof PACK_FILTERS)[number];

/** The toolbar's tabs, over the rows already loaded (AIV-P1-530). */
export const inPackFilter = (rows: PacksListRow[], filter: PackFilter) =>
  filter === 'all' ? rows : rows.filter((row) => (filter === 'notShared' ? row.shared.state === 'none' : row[filter]));

/** The table's columns, in order; the component adds each header from `packsList.columns`. */
export const PACKS_COLUMNS = ['job', 'pack', 'candidates', 'prepared', 'shared', 'decision'] as const;

export const sharedState = ({ active, expired, revoked }: WorkspacePack['links']): SharedState =>
  active > 0 ? { state: 'active', count: active } : expired + revoked > 0 ? { state: 'inactive' } : { state: 'none' };

/**
 * One rule for "packs are waiting" (AIV-P1-491): the Value dashboard's count and `/app/packs?decision=waiting`. A ready
 * pack, not decided, on an open job whose scoring guide is approved; a draft or a closed job's pack waits on nobody.
 */
export const isWaitingPack = (pack: { status: string }, job: { stage: string; rubric: { approved: boolean } }) =>
  pack.status === 'ready' && job.stage !== 'closed' && job.rubric.approved;

/** A row per pack in the contract's order (newest first); `titles` maps job ids to titles, `waitingJobs` the jobs whose ready packs wait. */
export const packsListRows = (
  packs: WorkspacePack[],
  titles: ReadonlyMap<string, string>,
  waitingJobs: ReadonlySet<string>,
): PacksListRow[] =>
  packs.map((p) => ({
    id: p.id,
    jobId: p.jobId,
    job: titles.get(p.jobId) ?? '',
    name: p.name,
    members: p.members,
    preparedAt: p.preparedAt.toISOString(),
    shared: sharedState(p.links),
    decided: p.status === 'decided',
    waiting: p.status === 'ready' && waitingJobs.has(p.jobId),
  }));
