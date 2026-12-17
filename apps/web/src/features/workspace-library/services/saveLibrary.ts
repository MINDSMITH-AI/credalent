'use server';

import { definitionInputSchema, evidencePolicySchema, templateInputSchema } from '@credalent/jobs';
import { log } from '@credalent/observability';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getLibrary } from '@/server/jobs';
import { workspaceAction } from '@/server/workspace';
import { outcome, type Outcome } from './outcome.ts';

// The workspace library's writes (AIV-P1-559). Admins of the active workspace only (`library.manage`, which also needs a
// second factor in the session); anyone else gets the 403 page. Each validates with the contract's own schema and again
// in the jobs module, which audits it. Logs the area only: never a name or a text.

const done = () => revalidatePath('/app/settings/library');

const save = workspaceAction('library.manage', (ctx, input) => getLibrary().saveDefinition(ctx, input), {
  input: definitionInputSchema,
});
const remove = workspaceAction('library.manage', (ctx, id) => getLibrary().deleteDefinition(ctx, id), {
  input: z.uuid(),
});
const saveTpl = workspaceAction('library.manage', (ctx, input) => getLibrary().saveTemplate(ctx, input), {
  input: templateInputSchema,
});
const removeTpl = workspaceAction('library.manage', (ctx, id) => getLibrary().deleteTemplate(ctx, id), {
  input: z.uuid(),
});
const policy = workspaceAction('library.manage', (ctx, input) => getLibrary().savePolicy(ctx, input), {
  input: evidencePolicySchema,
});

export async function saveDefinition(input: unknown): Promise<Outcome> {
  return outcome(async () => {
    const saved = await save(input as never);
    log.info({ area: 'library', kind: saved.kind }, 'library definition saved');
    done();
    return saved;
  });
}

export async function deleteDefinition(id: unknown): Promise<Outcome> {
  return outcome(async () => {
    await remove(id as never);
    done();
  });
}

export async function saveTemplate(input: unknown): Promise<Outcome> {
  return outcome(async () => {
    const saved = await saveTpl(input as never);
    done();
    return saved;
  });
}

export async function deleteTemplate(id: unknown): Promise<Outcome> {
  return outcome(async () => {
    await removeTpl(id as never);
    done();
  });
}

export async function savePolicy(input: unknown): Promise<Outcome> {
  return outcome(async () => {
    await policy(input as never);
    done();
  });
}
