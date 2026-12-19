'use server';

import { AiUnavailable, BudgetExceeded, SchemaMismatch } from '@credalent/ai';
import { log } from '@credalent/observability';
import { forbidden, unstable_rethrow } from 'next/navigation';
import { senioritySchema } from '@credalent/jobs';
import {
  getCatalogue,
  getCompetencyDrafting,
  getDetailsExtraction,
  getDomainDetection,
  getLibrary,
  getSkillProposing,
} from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import {
  suggestSkills,
  toDetectedIndustry,
  toDraftCompetency,
  type DetailsRead,
  type DraftResult,
} from '../domain/draft.ts';
import {
  DESCRIPTION_MAX,
  TEXT_MAX,
  defaultJobType,
  detailsToValues,
  formValues,
  guessJobType,
} from '../domain/jobNew.ts';
import { newJobOptions } from './newJobOptions.ts';

/**
 * How long after the competency draft the skill search may still hold the answer back (AIV-P1-560). Both start together,
 * so a search that is as quick as the draft costs nothing; a slower one is waited for at most this long and then left
 * out, so the draft returns at most 5 s later than without it. The search keeps its own 30 s task timeout (`@credalent/ai`).
 */
const SKILLS_GRACE_MS = 5000;

async function withinGrace<T>(work: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), SKILLS_GRACE_MS);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * "Draft competencies" (AIV-P1-008): validates step 1 (AGENTS.md 3.7) and, for an admin or recruiter of the active
 * workspace (`job.create`; anyone else gets the 403 page), drafts competencies from the job type, title and description,
 * then the suggestions for what it leaves out (AIV-P1-009), and beside them detects the hiring company's industry (AIV-P1-063,
 * AIV-P1-064). Saves nothing: the recruiter keeps, edits or removes each.
 */
export async function draftCompetencies(form: FormData): Promise<DraftResult> {
  try {
    // shortcut: the detection still answers regions that nothing reads (AIV-P2-137), drop them from the prompt with an eval run (AIV-P2-138).
    // The published version (ADR-013 point 15): it validates the job type and is the detection's pack and region list.
    const catalogue = await getCatalogue().getPublishedCatalogue();
    // AIV-P1-670: the first step posts only the description; the job's title, type and location are what it says, or what the
    // recruiter typed on the job card. The save checks the whole job again.
    const values = formValues(form);
    const description = values.description.trim();
    if (!description) return { status: 'empty' };
    if (values.title.length > TEXT_MAX || values.location.length > TEXT_MAX || description.length > DESCRIPTION_MAX)
      return { status: 'failed' };
    // Authorised in its own short transaction: the model call (up to a minute) must not hold a database connection.
    const allowed = await inActiveWorkspace(async (ctx) => {
      // `job.create`: anyone else gets the 403 page.
      const options = await newJobOptions(ctx);
      // The skills this workspace may match: the platform's offered ones and its own, never another workspace's.
      return {
        workspaceId: ctx.workspaceId,
        skills: (await getLibrary().getLibrary(ctx)).skills,
        clients: options.clients,
        hiringFocus: options.hiringFocus,
      };
    });
    if (!allowed) forbidden();
    // Only the first draft reads the description's details (the page says so with `extract`); a redraft keeps the card.
    let read: DetailsRead | undefined;
    if (form.get('extract') === '1') {
      try {
        const found = await getDetailsExtraction().extractDetails(allowed.value.workspaceId, description);
        read = {
          status: 'read',
          values: detailsToValues(found, allowed.value.clients),
          ...(found.salaryUnreadable && { salaryUnreadable: true }),
        };
      } catch (error) {
        unstable_rethrow(error);
        // An outage, the budget or an answer the contract rejected is no details: the recruiter fills the card in.
        log.warn({ area: 'job-new', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'details failed');
        read = { status: 'unavailable' };
      }
    }
    const title = values.title.trim() || (read?.status === 'read' ? (read.values.title ?? '') : '');
    const location = values.location.trim() || (read?.status === 'read' ? (read.values.location ?? '') : '') || null;
    // The job type the recruiter chose, else the title's (AIV-P1-165), else the workspace's hiring focus; none: ask.
    const jobType =
      values.jobType || guessJobType(title, catalogue) || defaultJobType(allowed.value.hiringFocus, catalogue);
    if (!jobType) return { status: 'needsJobType', details: read ?? { status: 'unavailable' } };
    // The recruiter's choice, else the description's: "Senior" shapes the first draft's levels too (AIV-P1-687).
    const stated = read?.status === 'read' ? read.values : {};
    const seniority = senioritySchema.safeParse(
      values.seniorityTrack
        ? { track: values.seniorityTrack, level: values.seniorityLevel }
        : { track: stated.seniorityTrack, level: stated.seniorityLevel },
    );
    const { workspaceId, skills: librarySkills } = allowed.value;
    const library = librarySkills
      .filter((s) => !s.orphan)
      .map((s) => ({
        key: s.key,
        name: s.name,
        source: s.origin === 'new' ? ('workspace' as const) : ('platform' as const),
        aliases: s.definition.aliases,
      }));
    // AIV-P1-558, AIV-P1-560: the skills the description states. Best effort: a failure (BudgetExceeded included) is logged
    // by name and swallowed, and the draft returns without suggestions. Out-of-catalogue names go to the review queue.
    // shortcut: a skill search outliving the 5 s grace keeps running after the response and still files out-of-catalogue
    // names to the review queue, but the recruiter does not see "needs platform review"; stream the suggestions if recruiters miss them.
    const skillsFound = (async () =>
      getSkillProposing().proposeFromDescription(
        workspaceId,
        { jobType, title, description },
        catalogue,
        library,
      ))().catch((error: unknown) => {
      log.warn({ area: 'job-new', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'skills failed');
      return null;
    });
    const [draft, detection] = await Promise.all([
      getCompetencyDrafting().draftCompetencies(
        workspaceId,
        { jobType, title, description, seniority: seniority.success ? seniority.data : null },
        catalogue,
      ),
      getDomainDetection()
        .detectDomain(workspaceId, { jobType, title, description, location }, catalogue)
        .catch((error: unknown) => {
          if (!(error instanceof AiUnavailable || error instanceof BudgetExceeded)) throw error;
          // An outage or the budget is no industry: the recruiter can still choose one with "Add industry skills".
          log.warn({ area: 'job-new', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'detect failed');
          return null;
        }),
    ]);
    const found = await withinGrace(skillsFound);
    const linksOf = (key: string) => catalogue.skills.find((s) => s.key === key)?.links.map((l) => l.competency) ?? [];
    return {
      status: 'drafted',
      competencies: [...draft.competencies, ...draft.suggestions].map((c) => toDraftCompetency(description, c)),
      leftOutNonSkill: draft.leftOutNonSkill,
      leftOutLine: draft.leftOut,
      guardNotes: draft.notes,
      jobType,
      ...(read && { details: read }),
      ...toDetectedIndustry(description, detection),
      skills: suggestSkills(found ?? { matched: [] }, library, linksOf, description, draft.competencies),
      skillsForReview: found?.proposed ?? 0,
      ...((!found || found.failed) && { skillsUnavailable: true as const }),
    };
  } catch (error) {
    unstable_rethrow(error);
    // The name only: the AI errors carry no prompt or output, but any error's detail could repeat the description.
    log.warn(
      {
        area: 'job-new',
        'error.type': error instanceof Error ? error.name : 'unknown',
        // Which schema rules the answer broke (AIV-P1-082): pattern-checked paths and codes, never output.
        ...(error instanceof SchemaMismatch && { 'credalent.ai.schema_rules': error.rules.join(' ') || '(dropped)' }),
      },
      'draft failed',
    );
    return { status: error instanceof BudgetExceeded ? 'budget' : 'failed' };
  }
}
