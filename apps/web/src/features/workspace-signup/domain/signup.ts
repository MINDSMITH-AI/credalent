import { FALLBACK_JOB_TYPE, offeredJobTypes, type CatalogueVersion } from '@credalent/jobs';
import { z } from 'zod';

// Creating a workspace after sign-in (AIV-P1-001). Pure: no React, no I/O (ADR-003). Name, email and password come
// from the sign-in tenant (AIV-P0-009), so the form asks only for what the tenant does not know.

/** The two catch-alls after the job types (labels `signup.focus.<key>`); the catalogue reserves both keys. */
export const CATCH_ALL_FOCUS = ['several', 'other'] as const;

/** A workspace's focus never offers the fallback job type: "Something else" says that. */
export const isFocusJobType = ({ key }: { key: string }) => key !== FALLBACK_JOB_TYPE;

/**
 * The hiring focus choices: the job types the published catalogue offers (their stored label), then the two catch-alls.
 * The key is what the workspace stores.
 */
export const hiringFocusKeys = (catalogue: CatalogueVersion): string[] => [
  ...offeredJobTypes(catalogue)
    .filter(isFocusJobType)
    .map((t) => t.key),
  ...CATCH_ALL_FOCUS,
];

export const HIRING_FOCUS_OTHER_MAX = 200;

export type CreateWorkspaceForm = { company: string; hiringFocus: string; hiringFocusOther?: string };

/** The posted form, validated against the published catalogue (AGENTS.md 3.7); null when it is not one we would send. */
export const parseCreateWorkspaceForm = (form: FormData, catalogue: CatalogueVersion): CreateWorkspaceForm | null => {
  const parsed = z
    .object({
      company: z.string().trim().max(200),
      // Optional (AIV-P1-165): left blank, the workspace has no focus and Add a job preselects no job type.
      hiringFocus: z.string().refine((key) => key === '' || hiringFocusKeys(catalogue).includes(key)),
      hiringFocusOther: z.string().trim().max(HIRING_FOCUS_OTHER_MAX),
    })
    .safeParse({
      company: form.get('company') ?? '',
      hiringFocus: form.get('hiringFocus') ?? '',
      hiringFocusOther: form.get('hiringFocusOther') ?? '',
    });
  if (!parsed.success) return null;
  const { hiringFocusOther, ...rest } = parsed.data;
  // The text belongs to "Something else" alone (AIV-P1-060): any other choice drops it, and blank stores nothing.
  return rest.hiringFocus === 'other' && hiringFocusOther ? { ...rest, hiringFocusOther } : rest;
};

/** An empty company names the workspace after the person (a solo recruiter). */
export const workspaceName = (company: string, person: string) => company || person;

/** What the form shows after a refused or failed submit: the error, and what was typed so nothing is lost. */
export type CreateWorkspaceState = { error: 'failed' | null; values: { company: string } };
export const initialCreateWorkspaceState: CreateWorkspaceState = {
  error: null,
  values: { company: '' },
};
