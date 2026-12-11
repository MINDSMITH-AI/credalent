// Archiving puts a person aside from the working lists (AIV-P2-140). It is tidying, not a hiring decision: it sends,
// deletes and changes nothing else, so it is refused while a process with the person is running (AGENTS.md 1.5).

/** The longest archive or restore reason, and the most people one confirm archives or restores. */
export const ARCHIVE_REASON_MAX = 500;
export const ARCHIVE_MAX = 50;

/** What a member's archive refuses: a live process on a job (named), or an open evidence request. */
export type ArchiveBlock = { kind: 'process'; jobTitle: string } | { kind: 'request' };

/** One application of the person, as the check reads it from intake, jobs, interviews, decisions and evidence. */
export type ProcessFacts = {
  jobTitle: string;
  jobOpen: boolean;
  /** Intake's stage. */
  stage: string;
  /** An interview that is not completed or cancelled. */
  ongoingInterview: boolean;
  /** In a decision pack with no recorded decision. */
  undecidedPack: boolean;
  /** An evidence request that is not closed: Credalent would go on reminding the person. */
  openRequest: boolean;
};

// Chosen for interview, or shortlisted for the next round by a recorded decision (intake's stages).
const IN_PROCESS = new Set(['interview', 'round2_shortlist']);
// A recorded "Do not advance", a withdrawal, or a removal from the job (AIV-P1-465) ends the process on that job whatever interview is still planned; a
// later pack with no decision starts it again ("Not advanced" can join a later pack, intake's domain).
const ENDED = new Set(['not_advanced', 'withdrawn', 'removed']);

/** Why the person cannot be archived now, or null. A live process on an open job comes before an open request. */
export function archiveBlock(applications: ProcessFacts[]): ArchiveBlock | null {
  const live = applications.find(
    (a) => a.jobOpen && (a.undecidedPack || (!ENDED.has(a.stage) && (IN_PROCESS.has(a.stage) || a.ongoingInterview))),
  );
  if (live) return { kind: 'process', jobTitle: live.jobTitle };
  return applications.some((a) => a.openRequest) ? { kind: 'request' } : null;
}
