import type { RowInterview } from '@/features/ranking/domain/ranking.ts';
import type { ExplanationStatement, RankingRow } from '@credalent/assessment';
import type { ListedProfile, AuthorshipCheckView, ReferenceView } from '@credalent/evidence';
import type { Stage } from '@credalent/intake';
import type { Glance } from '@/features/ranking/domain/glance.ts';
import type { CvFacts } from './cvFacts.ts';
import type { CvDownload } from './cvDownloads.ts';
import type { CvView } from './cvStatus.ts';
import type { EvidenceCard, SourceNoteView } from './evidenceCards.ts';
import type { ReadingView } from './codeReading.ts';
import type { FilesRead } from './filesRead.ts';
import type { NeedRow } from './needs.ts';
import type { AddedLink, CvLink } from './workLinks.ts';

/**
 * The profile's address: opaque ids only (AGENTS.md 1.2). The job is required: a profile is always for one job. `from`
 * is the origin token of the page that links here (interviews' origin.ts), so the breadcrumb leads back to it.
 */
export const profileHref = (candidateId: string, jobId: string, from?: string) =>
  `/app/candidates/${candidateId}?job=${jobId}${from ? `&from=${from}` : ''}`;

/** The element id of a cited item on its evidence card, which a cited phrase in "Why they are ranked here" scrolls to. */
export const evidenceAnchor = (itemId: string) => `evidence-${itemId}`;

/** The element id of a competency's evidence card, which a cell of the job's evidence by competency opens (AIV-P1-105). */
export const competencyAnchor = (competencyId: string) => `competency-${competencyId}`;

/**
 * The profile's sections, in page order: each id is its heading's element id, which "On this page" links to and moves
 * focus to (AIV-P1-165 §11).
 */
export const SECTIONS = ['needs', 'history', 'questions', 'evidence', 'notes', 'detail', 'roles'] as const;

/** How the candidate fits the job: nothing is assessed before a rubric is approved, and not everyone is scored yet. */
export type Fit =
  | { status: 'awaiting_rubric' }
  | { status: 'not_scored' }
  | ({ status: 'scored' } & Pick<
      RankingRow,
      'rank' | 'backedScore' | 'upperBound' | 'meetsNeed' | 'competencyCount'
    > & {
        /** A shared claims-only band's last position, as `tiedRank` gives it: "Tied #7–19 of N" (AIV-P2-164). */
        tiedTo?: number;
        /** How many candidates the job's ranking lists: "#1 of N". */
        ranked: number;
        /** Of those, the people with no assessment yet: "· 3 not assessed yet" (AIV-P1-488). */
        notAssessed: number;
        /** Competencies whose "up to" level (a CV line counted once) is above the proven one: "if their two open claims hold". */
        openClaims: number;
        /** The one status line, the same as on the candidate's ranking row (AIV-P1-256). */
        glance?: Glance;
        /** Removed from the job (AIV-P1-465): the scores stay, with no position. */
        removed?: true;
      });

export type ProfileExplanation =
  { source: 'ai' | 'template'; statements: ExplanationStatement[] } | 'unavailable' | null;

/** The top of the candidate evidence profile (AIV-P1-043) as the page hands it to the browser: plain data. */
export type ProfileData = {
  skillSources?: Record<string, { name: string; limit: string; quote?: string }>;
  skillScore?: Omit<import('@credalent/assessment').SkillScore, 'fingerprint'> | null;
  /** Each required skill's gap state (AIV-P1-564), by skill id. */
  skillGaps?: Record<string, import('./skillGaps.ts').SkillGapView>;
  jobId: string;
  jobTitle: string;
  /** The agency client the job is for (AIV-P1-264's header), for admins and recruiters; null otherwise. */
  client: string | null;
  /** Null only if the person record is gone. */
  name: string | null;
  stage: Stage;
  /** Their hire is recorded for this job, which is no intake stage. */
  hired?: true;
  /** The application's current interview round, so the profile names the stage the ranking does (AIV-P1-321). */
  interview?: RowInterview;
  /** Archived (AIV-P2-140): the "Archived" badge; the profile and its history stay as they are. */
  archived: boolean;
  /** Not assessed yet (AIV-P2-160): only the CV has been read. */
  held?: true;
  /** Whether this member may archive or restore the person (admins and recruiters); the server decides and checks again. */
  canArchive: boolean;
  fit: Fit;
  /** The snapshot the fit and "Why" come from, which their AI feedback names (AIV-P1-126); null when not scored. */
  resultId: string | null;
  /** Whether this member may mark AI output helpful or correct it (not interviewers, AIV-P1-126); the server decides. */
  canRateAi: boolean;
  /**
   * "Why they are ranked here" (AIV-P1-033); null when there is no result on the approved rubric version; `unavailable`
   * when it could not be read or stored this time (AIV-P1-421). A promise while the page streams it in (AIV-P1-779).
   */
  explanation: ProfileExplanation | Promise<ProfileExplanation>;
  /** "Competency by competency" (AIV-P1-045), heaviest first; empty with no result on the approved rubric version. */
  competencies: EvidenceCard[];
  references?: ReferenceView[];
  referenceHref?: string;
  /** Repositories whose commits were read (not forks, not unreachable, not still being checked): the GitHub card's count. */
  readRepositories?: string[];
  githubChecks?: Pick<AuthorshipCheckView, 'sourceId' | 'repository' | 'provenAt' | 'loginCapped' | 'proofDiffers'>[];
  /** Each stored CV, for "Download CV" (admins and recruiters, AIV-P1-707); absent for a job-scoped member and with none. */
  cvDownloads?: CvDownload[];
  /** The candidate's own files read per repository, for the job's competencies with code anchors (AIV-P1-193). */
  filesRead?: FilesRead[];
  /** The AI readings of the candidate's code by competency id (AIV-P1-195); absent when there are none. */
  codeReadings?: Record<string, ReadingView[]>;
  /** "Against what the job needs" (AIV-P1-044), in the cards' order; empty with no result on the approved version. */
  needs: NeedRow[];
  /** "Unusual content in this source" notes on the candidate's sources; admins and recruiters only. */
  notes: SourceNoteView[];
  /**
   * What the CV itself says, above the status line (AIV-P1-256): the current position and the statements this job
   * does not score. Null when not scored or the CV gives none. CV statements, never verified.
   */
  cvFacts: CvFacts | null;
  /** Not scored yet: where the CV is, and "Try again" where a person can act (AIV-P1-165 §7, AIV-P1-134). */
  cv: CvView | null;
  /**
   * The CV's file name while no name is read from it (admins and recruiters): shown in place of "Unnamed applicant",
   * on screen only (AGENTS.md 1.2).
   */
  fileName: string | null;
  /** Whether this member may correct the candidate's name (admins and recruiters, AIV-P1-165 §8); the server decides. */
  canRename: boolean;
  /** Admins and recruiters resolve a flagged contradiction (AIV-P2-063). */
  canResolveContradictions?: true;
  /** Counted as assessed for this job (`assessedResults`); absent with no result, or an empty one on no CV. */
  assessed?: true;
  /** The job is closed: the profile says so, and nothing that needs it open is offered (AIV-P1-799). */
  closed?: true;
  /** Whether this member may request evidence (admins and recruiters on an open job, AIV-P1-038); the server decides. */
  canRequestEvidence: boolean;
  /** Lines of the CV the newest mapping could not cite, so did not map (AIV-P1-156): a count, never the lines. */
  uncitedLinkCount: number;
  /**
   * GitHub profiles the CV lists that could not be read (AIV-P1-179): claims, counting zero. The login is shown on
   * this page only (AGENTS.md 1.2), and null for a job-scoped member, who sees summaries, not the CV's details (1.9).
   */
  listedProfiles: (Omit<ListedProfile, 'login'> & { login: string | null })[];
  /**
   * Repositories not read yet because Credalent's GitHub access is unavailable (AIV-P1-259): a read status, not a
   * finding about the candidate. The URL is null for a job-scoped member (AGENTS.md 1.9).
   */
  unavailableRepositories: { sourceId: string; url: string | null }[];
  /** The candidate's application on the job, which "Add a work link" adds to (AIV-P1-469). */
  applicationId: string;
  /** Whether this member may add a work link (admins and recruiters, AIV-P1-469); the server decides and checks again. */
  canAddLink: boolean;
  /** The links members added by hand, oldest first, each with its read's state (AIV-P1-469). */
  addedLinks: AddedLink[];
  /** The CV's work links that could not be read (AIV-P1-470): each counts zero, and can be asked about. */
  cvLinks: CvLink[];
  /** The CV's work links past the cap of 5, not read: "3 more links in the CV were not read" (AIV-P1-470). */
  cvLinksNotRead: number;
};
