'use server';

import { AiUnavailable, BudgetExceeded, SchemaMismatch } from '@credalent/ai';
import { log } from '@credalent/observability';
import { forbidden, unstable_rethrow } from 'next/navigation';
import { senioritySchema, type SkillsFound } from '@credalent/jobs';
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
  placeSkills,
  toDetectedIndustry,
  toDraftCompetency,
  type DetailsRead,
  type DraftResult,
} from '../domain/draft.ts';
import { withCloseDay } from '../domain/closeDay.ts';
import {
  DESCRIPTION_MAX,
  TEXT_MAX,
  defaultJobType,
  detailsToValues,
  fallbackJobType,
  formValues,
  guessJobType,
} from '../domain/jobNew.ts';
import { newJobOptions } from './newJobOptions.ts';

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
          values: withCloseDay(detailsToValues(found, allowed.value.clients), description),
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
    // The job type the recruiter chose, else the title's (AIV-P1-165), else the workspace's hiring focus, else the
    // fallback (AIV-P1-691), so a job nothing matches is still drafted. With no title read (the details call failed, or
    // the description names none) nothing has been matched, so the recruiter is asked rather than given the fallback.
    const jobType =
      values.jobType ||
      guessJobType(title, catalogue) ||
      defaultJobType(allowed.value.hiringFocus, catalogue) ||
      (title && fallbackJobType(catalogue));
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
    const drafted = [...draft.competencies, ...draft.suggestions];
    // AIV-P1-558, AIV-P1-696: each drafted competency's group of skills, stated and suggested, read once the competencies
    // are known, and waited for: nothing found is dropped. Best effort: a failure (BudgetExceeded included) is logged by
    // name and the draft returns without skills, saying so. Out-of-catalogue names go to the review queue.
    // shortcut: the skills call runs after the draft (each up to 60 s and one retry), so "Draft competencies" takes longer;
    // stream the skills after the draft appears if recruiters find it slow.
    let found: SkillsFound | null = null;
    try {
      found = await getSkillProposing().proposeFromDescription(
        workspaceId,
        {
          jobType,
          title,
          description,
          competencies: drafted.map((c) => ({
            name: c.name,
            evidenceExpected: c.evidenceExpected,
            citations: c.citations,
          })),
        },
        catalogue,
        library,
      );
    } catch (error) {
      unstable_rethrow(error);
      log.warn({ area: 'job-new', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'skills failed');
    }
    return {
      status: 'drafted',
      competencies: drafted.map((c) => toDraftCompetency(description, c)),
      leftOutNonSkill: draft.leftOutNonSkill,
      leftOutLine: draft.leftOut,
      guardNotes: draft.notes,
      jobType,
      ...(read && { details: read }),
      ...toDetectedIndustry(description, detection),
      skills: placeSkills(found?.skills ?? [], library),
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
