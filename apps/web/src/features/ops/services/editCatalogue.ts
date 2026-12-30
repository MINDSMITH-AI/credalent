'use server';

import { addSkillAliasSchema, CatalogueError } from '@credalent/jobs';
import { log } from '@credalent/observability';
import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import {
  operatorName,
  platformOperator,
  requestCatalogueEval,
  setCatalogueEntryState,
  saveCatalogueCompetency,
  saveCatalogueFamily,
  saveCatalogueJobType,
  saveCataloguePack,
  saveCatalogueRoleFamily,
  saveCatalogueSkill,
  saveCataloguePlatformCompetency,
  mergeCatalogueSkillProposal,
} from '@/server/operator';
import {
  draftCompetencySchema,
  draftJobTypeSchema,
  draftPackSchema,
  draftPlatformCompetencySchema,
  draftSkillSchema,
  entryStateSchema,
  invalidResult,
  type CatalogueSaveResult,
} from '../domain/catalogueEditor.ts';
import { evalRequestSchema } from '../domain/catalogueEval.ts';
import { draftFamilySchema, draftRoleFamilySchema } from '../domain/families.ts';

// The master data server actions (AIV-P2-045). Operators only: anyone else gets a 403 and nothing changes.
// Input is parsed here against the jobs module's schemas (and again by the module); a refusal comes back as a value, so
// the form can show it under its field. A save is live to recruiters at once (AIV-P2-136).

async function attempt(write: () => Promise<unknown>): Promise<CatalogueSaveResult> {
  try {
    await write();
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof CatalogueError)
      return {
        ok: false,
        error: error.code,
        ...(error.field && { field: error.field }),
        ...(error.duplicateOf && { duplicateOf: error.duplicateOf }),
        ...(error.duplicateIn && { duplicateIn: error.duplicateIn }),
        ...(error.blockedBy && { blockedBy: error.blockedBy }),
        ...(error.code === 'stale' && { by: error.by && (await operatorName(error.by)) }),
      };
    // The name only: a database error can quote the refused text (AGENTS.md 1.2).
    log.error({ area: 'ops', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'catalogue save failed');
    return { ok: false, error: 'failed' };
  }
  // 'layout': every master data page under it shows the draft.
  revalidatePath('/ops/master-data', 'layout');
  return { ok: true };
}

/** Adds a pack, or edits its label (and its key while it is new in the draft). */
export async function saveDraftPackAction(input: unknown): Promise<CatalogueSaveResult> {
  await platformOperator('master_data.edit');
  const parsed = draftPackSchema.safeParse(input);
  return parsed.success ? attempt(() => saveCataloguePack(parsed.data)) : invalidResult(parsed.error);
}

/** Adds or edits a competency, after the fairness check and the core limit. */
export async function saveDraftCompetencyAction(input: unknown): Promise<CatalogueSaveResult> {
  await platformOperator('master_data.edit');
  const parsed = draftCompetencySchema.safeParse(input);
  return parsed.success ? attempt(() => saveCatalogueCompetency(parsed.data)) : invalidResult(parsed.error);
}

/** Adds a job type, or edits its texts, default competencies and place in the Add a job list (AIV-P2-047, AIV-P1-683). */
export async function saveDraftJobTypeAction(input: unknown): Promise<CatalogueSaveResult> {
  await platformOperator('master_data.edit');
  const parsed = draftJobTypeSchema.safeParse(input);
  return parsed.success ? attempt(() => saveCatalogueJobType(parsed.data)) : invalidResult(parsed.error);
}

/** Adds a job family, or edits its label (AIV-P1-556). */
export async function saveDraftFamilyAction(input: unknown): Promise<CatalogueSaveResult> {
  await platformOperator('master_data.edit');
  const parsed = draftFamilySchema.safeParse(input);
  return parsed.success ? attempt(() => saveCatalogueFamily(parsed.data)) : invalidResult(parsed.error);
}

/** Adds or edits a skill with its aliases and links; with a proposal it approves it in the same save (AIV-P1-558). */
export async function saveDraftSkillAction(input: unknown): Promise<CatalogueSaveResult> {
  await platformOperator('master_data.edit');
  const parsed = draftSkillSchema.safeParse(input);
  return parsed.success ? attempt(() => saveCatalogueSkill(parsed.data)) : invalidResult(parsed.error);
}

/** Adds or edits a platform competency with its linked skills (AIV-P1-683). */
export async function savePlatformCompetencyAction(input: unknown): Promise<CatalogueSaveResult> {
  await platformOperator('master_data.edit');
  const parsed = draftPlatformCompetencySchema.safeParse(input);
  return parsed.success ? attempt(() => saveCataloguePlatformCompetency(parsed.data)) : invalidResult(parsed.error);
}

/** Merges a review-queue proposal into a skill as an alias (AIV-P1-558). */
export async function mergeSkillProposalAction(input: unknown): Promise<CatalogueSaveResult> {
  await platformOperator('master_data.edit');
  const parsed = addSkillAliasSchema.safeParse(input);
  return parsed.success ? attempt(() => mergeCatalogueSkillProposal(parsed.data)) : invalidResult(parsed.error);
}

/** Places a job type, as a role, in a family (AIV-P1-556). */
export async function saveDraftRoleFamilyAction(input: unknown): Promise<CatalogueSaveResult> {
  await platformOperator('master_data.edit');
  const parsed = draftRoleFamilySchema.safeParse(input);
  return parsed.success ? attempt(() => saveCatalogueRoleFamily(parsed.data)) : invalidResult(parsed.error);
}

/** Moves a definition along its lifecycle with the operator's reason (AIV-P1-555); only an operator may. */
export async function setEntryStateAction(input: unknown): Promise<CatalogueSaveResult> {
  await platformOperator('master_data.edit');
  const parsed = entryStateSchema.safeParse(input);
  return parsed.success ? attempt(() => setCatalogueEntryState(parsed.data)) : invalidResult(parsed.error);
}

/** "Run the eval" on the draft as the page showed it (AIV-P2-048): queues a worker run; one at a time per draft. */
export async function runCatalogueEvalAction(input: unknown): Promise<CatalogueSaveResult> {
  await platformOperator('quality.run');
  const parsed = evalRequestSchema.safeParse(input);
  return parsed.success ? attempt(() => requestCatalogueEval(parsed.data)) : { ok: false, error: 'failed' };
}
