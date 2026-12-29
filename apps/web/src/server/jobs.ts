import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import type {
  ApprovedRubricReads,
  CatalogueReads,
  CompetencyDrafting,
  DetailsExtracting,
  DomainDetecting,
  JobsContract,
  ListingAppeals,
  SkillProposing,
  SkillReview,
  WorkspaceLibrary,
} from '@credalent/jobs';
import {
  createApprovedRubricReads,
  createCatalogueReads,
  createCompetencyDrafting,
  createDetailsExtraction,
  createDomainDetection,
  createJobs,
  createLibrary,
  createListingAppeals,
  createSkillProposing,
  createSkillReview,
} from '@credalent/jobs/composition';
import { getAi } from './ai';
import { getDb } from './db';
import { outboundOn } from './notifications';
import { getWorkspaces } from './workspace';

let jobs: JobsContract | undefined;
/** The app's one jobs module instance; every call takes the request context from `inActiveWorkspace`. */
// Where sending is on, approving a rubric lists the job on the candidate site (owner, 18 Dec 2026); the pilot never.
export const getJobs = (): JobsContract =>
  (jobs ??= createJobs(getWorkspaces(), createAudit(getDb()), undefined, { autoListing: outboundOn() }));

let appeals: ListingAppeals | undefined;
/** An owner's appeal of a moderation decision (AIV-P5-062); every call takes the request context from `inActiveWorkspace`. */
export const getListingAppeals = (): ListingAppeals =>
  (appeals ??= createListingAppeals(getWorkspaces(), createAudit(getDb())));

let library: WorkspaceLibrary | undefined;
/** The workspace library (AIV-P1-559); every call takes the request context from `inActiveWorkspace` or `workspaceAction`. */
export const getLibrary = (): WorkspaceLibrary => (library ??= createLibrary(getWorkspaces(), createAudit(getDb())));

let drafting: CompetencyDrafting | undefined;
/** "Draft competencies" (AIV-P1-008) on the app's AI client. */
export const getCompetencyDrafting = (): CompetencyDrafting => (drafting ??= createCompetencyDrafting(getAi()));

let extraction: DetailsExtracting | undefined;
/** "Read the job's details" (AIV-P1-670) on the app's AI client. */
export const getDetailsExtraction = (): DetailsExtracting => (extraction ??= createDetailsExtraction(getAi()));

let detection: DomainDetecting | undefined;
/** "Detect the job's industry" (AIV-P1-063) on the app's AI client. */
export const getDomainDetection = (): DomainDetecting => (detection ??= createDomainDetection(getAi()));

let proposing: SkillProposing | undefined;
/** "Propose skills from a job description" (AIV-P1-558): what it finds waits in the operators' review queue. */
export const getSkillProposing = (): SkillProposing =>
  (proposing ??= createSkillProposing(getAi(), createSkillReview(getDb(), createAudit(getDb()))));

let review: SkillReview | undefined;
/** The skills review queue (AIV-P1-558): a recruiter's typed skill name is filed here (AIV-P1-670). */
export const getSkillReview = (): SkillReview => (review ??= createSkillReview(getDb(), createAudit(getDb())));

let catalogue: CatalogueReads | undefined;
/** The catalogue (ADR-013): everything outside /ops reads only its latest published version. */
export const getCatalogue = (): CatalogueReads => (catalogue ??= createCatalogueReads(getDb()));

/**
 * The approved rubric's competency names by id, for the ranked table's "Missing critical evidence" (AIV-P1-034). Not
 * authorised itself: call it in the member's transaction only after `listRanking` authorised the job.
 */
export const getApprovedRubricReads = (): ApprovedRubricReads => createApprovedRubricReads();
