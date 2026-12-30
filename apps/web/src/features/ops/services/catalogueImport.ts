'use server';

import {
  CatalogueError,
  CATALOGUE_FILE_KIND,
  CatalogueImportError,
  catalogueFileSchema,
  fieldPath,
  type CatalogueFile,
  type FileGroup,
} from '@credalent/jobs';
import { log } from '@credalent/observability';
import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { importCatalogue, platformOperator, previewCatalogueImport } from '@/server/operator';
import {
  importCounts,
  importReasonSchema,
  MAX_IMPORT_BYTES,
  type ImportPreviewResult,
  type ImportRefusal,
  type ImportResult,
} from '../domain/catalogueImport.ts';

// The catalogue import's server actions (AIV-P1-567). Operators only: anyone else gets a 403 and nothing changes. The
// file is read in memory and never stored: the preview answers with the changes, and Confirm sends the same file again
// with the reason, so nothing waits on the server between the two.

/** Where a catalogue file's first mistake is: ['skills', 2, 'name'] is skills, entry 3, "name". */
function fileFault(path: readonly PropertyKey[]): Extract<ImportRefusal, { error: 'invalid' }> {
  const [first, index, ...rest] = path;
  const entry = typeof index === 'number';
  return {
    error: 'invalid',
    group: entry ? (first as FileGroup) : null,
    number: entry ? index + 1 : null,
    field: fieldPath(entry ? rest : path),
  };
}

/** The file of the form, parsed, or why it is not a catalogue file. */
async function fileOf(form: FormData): Promise<{ file: CatalogueFile } | ({ ok: false } & ImportRefusal)> {
  const upload = form.get('file');
  if (!(upload instanceof File) || upload.size === 0) return { ok: false, error: 'unreadable' };
  if (upload.size > MAX_IMPORT_BYTES) return { ok: false, error: 'tooLarge' };
  let json: unknown;
  try {
    json = JSON.parse(await upload.text());
  } catch {
    return { ok: false, error: 'unreadable' };
  }
  const parsed = catalogueFileSchema.safeParse(json);
  if (parsed.success) return { file: parsed.data };
  // The validator's own words never reach the page: only where the first mistake is.
  return (json as { kind?: unknown } | null)?.kind === CATALOGUE_FILE_KIND
    ? { ok: false, ...fileFault(parsed.error.issues[0]?.path ?? []) }
    : { ok: false, error: 'notCatalogue' };
}

function refusal(error: unknown): { ok: false } & ImportRefusal {
  unstable_rethrow(error);
  if (error instanceof CatalogueImportError)
    return {
      ok: false,
      error: 'refused',
      group: error.group,
      entry: error.entry,
      code: error.code,
      detail: error.detail,
      ...(error.blockedBy && { blockedBy: error.blockedBy }),
    };
  if (error instanceof CatalogueError && (error.code === 'stale' || error.code === 'no_changes'))
    return { ok: false, error: error.code };
  // The name only: a database error can quote the refused text (AGENTS.md 1.2).
  log.error({ area: 'ops', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'catalogue import failed');
  return { ok: false, error: 'failed' };
}

/** "Check file": what the import would add, change and archive. Nothing is saved. */
export async function previewImportAction(form: FormData): Promise<ImportPreviewResult> {
  await platformOperator('master_data.edit');
  const read = await fileOf(form);
  if (!('file' in read)) return read;
  try {
    return { ok: true, ...(await previewCatalogueImport(read.file)) };
  } catch (error) {
    return refusal(error);
  }
}

/** "Import": the previewed file becomes one new catalogue version with the operator's reason, or nothing changes. */
export async function confirmImportAction(form: FormData): Promise<ImportResult> {
  await platformOperator('master_data.edit');
  const reason = importReasonSchema.safeParse(form.get('reason'));
  const version = Number(form.get('version'));
  if (!reason.success) return { ok: false, error: 'reason' };
  if (!Number.isInteger(version)) return { ok: false, error: 'stale' };
  const read = await fileOf(form);
  if (!('file' in read)) return read;
  try {
    const changes = await importCatalogue({ version, reason: reason.data, file: read.file });
    revalidatePath('/ops/master-data', 'layout');
    if (changes === 'waiting') return { ok: true, waiting: true };
    return { ok: true, version: version + 1, counts: importCounts(changes) };
  } catch (error) {
    return refusal(error);
  }
}
