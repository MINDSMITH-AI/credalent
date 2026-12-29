// Import and export of the platform catalogue as the operator's page shows it (AIV-P1-567). Pure (ADR-003).
import {
  FILE_SCOPES,
  type CatalogueChange,
  type CatalogueErrorCode,
  type FileGroup,
  type FileScope,
} from '@credalent/jobs';
import { z } from 'zod';

export type { CatalogueChange, FileScope };
/** No choice for regions, which no screen lists (AIV-P1-770); "all" still holds the stored ones, so a file reads back. */
export const EXPORT_SCOPES = FILE_SCOPES.filter((scope) => scope !== 'regions');

export const exportHref = (scope: FileScope) => `/ops/master-data/export?scope=${scope}` as const;
export const IMPORT_HREF = '/ops/master-data/import';

/** A catalogue file is text; the whole catalogue is a few hundred kilobytes. Server actions take 6 MB at most. */
export const MAX_IMPORT_BYTES = 4 * 1024 * 1024;

/** The reason a new version is published with: the audit log's note (ADR-013), 10 to 500 characters. */
export const importReasonSchema = z.string().trim().min(10).max(500);

/** Why a file was not previewed or imported. `entry` names the file's own definition, never a candidate's value. */
export type ImportRefusal =
  /** A catalogue file with a mistake: where its first one is. `number` counts the group's entries from 1. */
  | { error: 'invalid'; group: FileGroup | null; number: number | null; field: string }
  /** Not a catalogue file at all. */
  | { error: 'notCatalogue' }
  | { error: 'tooLarge' | 'unreadable' | 'stale' | 'no_changes' | 'reason' | 'failed' }
  /** A definition one of the catalogue's rules refused; `code` is the rule, as the editor names it. */
  | { error: 'refused'; group: FileGroup; entry: string; code: CatalogueErrorCode | 'invalid'; detail: string | null };

export type ImportPreviewResult =
  { ok: true; version: number; changes: readonly CatalogueChange[] } | ({ ok: false } & ImportRefusal);
export type ImportResult =
  | { ok: true; version: number; counts: { added: number; edited: number; retired: number } }
  // Nothing is imported yet: a second person must agree first (AIV-P2-200).
  | { ok: true; waiting: true }
  | ({ ok: false } & ImportRefusal);

/** A schema path in words the page can show: ['skills', 2, 'aliases', 0, 'alias'] is skills, entry 3, "aliases › 1 › alias". */
export function fileFault(path: readonly PropertyKey[]): Extract<ImportRefusal, { error: 'invalid' }> {
  const [first, index, ...rest] = path;
  const entry = typeof index === 'number';
  const field = (entry ? rest : path).map((part) => (typeof part === 'number' ? part + 1 : String(part))).join(' › ');
  return { error: 'invalid', group: entry ? (first as FileGroup) : null, number: entry ? index + 1 : null, field };
}

/** "2 added, 3 changed, 1 archived": the preview's and the confirmation's counts. */
export const importCounts = (changes: readonly Pick<CatalogueChange, 'kind'>[]) => ({
  added: changes.filter((c) => c.kind === 'added').length,
  edited: changes.filter((c) => c.kind === 'edited').length,
  retired: changes.filter((c) => c.kind === 'retired').length,
});

/** Where the import is: no file yet, a preview of the chosen file (with the last refusal, if any), or imported. */
export type ImportStep =
  | { step: 'empty'; refusal?: ImportRefusal }
  | { step: 'preview'; file: File; version: number; changes: readonly CatalogueChange[]; refusal?: ImportRefusal }
  | { step: 'done'; result: Extract<ImportResult, { ok: true }> };
