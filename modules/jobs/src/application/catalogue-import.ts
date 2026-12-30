import { z } from 'zod';
import { isOffered, nameKey, type EntryState } from '../domain/catalogue.ts';
import { catalogueDiff, type CatalogueChange } from '../domain/catalogue-diff.ts';
import {
  CatalogueError,
  type CatalogueErrorCode,
  type DraftCompetencyInput,
  type DraftHintInput,
  type EntryStateInput,
} from '../domain/catalogue-draft.ts';
import { catalogueFile, fieldPath, type CatalogueFile, type FileGroup } from '../domain/catalogue-file.ts';
import type { catalogueEditor } from './catalogue-editor.ts';

// Import a catalogue file (AIV-P1-567): each definition in the file goes through the editor's own save, in the open
// draft that `catalogueLive` then publishes as one version. So an import obeys every rule a hand edit does (fairness,
// references, limits, one name per kit), and a refused entry rolls the whole import back. A definition the file does
// not hold is left as it is; one the file marks archived is archived.
//
// shortcut: every save re-reads the catalogue, so an import costs one full read per changed entry; fine for a sync of
// tens of definitions, slow for thousands. Give the saves a shared in-memory draft before bulk loads are routine.

type Editor = ReturnType<typeof catalogueEditor>;

/** An entry of the file that a save refused: which one, and the rule's code (or `invalid` with the field's path). */
export class CatalogueImportError extends Error {
  readonly group: FileGroup;
  /** The entry's key, or a kit competency's kit and name: the file's own identifiers. */
  readonly entry: string;
  readonly code: CatalogueErrorCode | 'invalid';
  readonly detail: string | null;
  /** The entry in the way, for the refusals that name one (catalogue data). */
  readonly blockedBy: string | null;
  constructor(
    group: FileGroup,
    entry: string,
    code: CatalogueErrorCode | 'invalid',
    detail: string | null,
    blockedBy: string | null = null,
  ) {
    super(`Catalogue import: ${group} ${code}`);
    this.name = 'CatalogueImportError';
    this.group = group;
    this.entry = entry;
    this.code = code;
    this.detail = detail;
    this.blockedBy = blockedBy;
  }
}

/** Ends a preview: carries what the import would change, and rolls its transaction back so nothing is saved. */
export class CatalogueImportPreview extends Error {
  readonly changes: readonly CatalogueChange[];
  constructor(changes: readonly CatalogueChange[]) {
    super('Catalogue import preview');
    this.name = 'CatalogueImportPreview';
    this.changes = changes;
  }
}

export type CatalogueImportInput = {
  version: number;
  revision: number;
  /** The operator's reason: the version's publish reason and the reason of each state move. */
  reason: string;
  file: CatalogueFile;
  /** Apply, read the changes, then throw `CatalogueImportPreview` so the transaction rolls back. */
  preview?: boolean;
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const withoutState = <T extends { state: EntryState }>({ state: _state, ...rest }: T) => rest;

// No answer is given to a duplicate warning: a new or renamed definition that reads like another is refused
// (`duplicate`), named, and the operator adds that one by hand with their reason.
const extras = (state: EntryState, adding: boolean) => ({ ...(adding && state === 'draft' && { draft: true }) });
const repeated = <T>(entries: readonly T[], id: (entry: T) => string) =>
  entries.find((e, i) => entries.findIndex((o) => id(o) === id(e)) !== i);
const hintId = (h: { region: string; name: string }) => `${h.region}: ${nameKey(h.name)}`;
const competencyId = (c: { name: string }) => nameKey(c.name);
const live = <T extends { state: EntryState }>(entries: readonly T[]) => entries.filter((e) => e.state !== 'archived');
const onlyArchived = <T extends { state: EntryState }>(entries: readonly T[]) =>
  entries.filter((e) => e.state === 'archived');
/**
 * A kit's entries of the file, one per name: the live one, or with none live the first archived one, which asks to
 * archive the stored entry. An archived entry beside a live one of its name is the kit's history and is left alone.
 */
const named = <T extends { state: EntryState }>(entries: readonly T[], id: (entry: T) => string) =>
  [
    ...live(entries),
    ...entries.filter((e) => e.state === 'archived' && !live(entries).some((o) => id(o) === id(e))),
  ].filter((e, i, all) => all.findIndex((o) => id(o) === id(e)) === i);

/** Applies the file to the open draft through the editor's saves and returns what changed against the published version. */
export async function applyCatalogueFile(
  editor: Editor,
  operatorId: string,
  { version, reason, file, preview, ...input }: CatalogueImportInput,
): Promise<readonly CatalogueChange[]> {
  let revision = input.revision;
  const current = async () => {
    const { draft } = await editor.getEditor();
    if (!draft) throw new CatalogueError('no_draft');
    return { draft, now: catalogueFile(draft, 'all') };
  };
  /** One save, at the draft's next revision; a refusal names the file's entry. */
  const save = async (
    group: FileGroup,
    entry: string,
    work: (at: { version: number; revision: number }) => Promise<void>,
  ) => {
    try {
      await work({ version, revision });
      revision += 1;
    } catch (error) {
      if (error instanceof CatalogueError)
        throw new CatalogueImportError(group, entry, error.code, error.field ?? null, error.blockedBy);
      // The field only, never the validator's words: the page shows it to the operator.
      if (error instanceof z.ZodError)
        throw new CatalogueImportError(group, entry, 'invalid', fieldPath(error.issues[0]?.path ?? []) || null);
      throw error;
    }
  };

  // A file names a definition once, and a kit competency or hint by its name: a repeat, in the file or already in
  // the kit, cannot be matched to one entry, so it is refused before anything is saved.
  for (const group of ['families', 'competencies', 'jobTypes', 'skills', 'regions', 'packs'] as const) {
    const entries: readonly { key: string }[] = file[group] ?? [];
    const twice = repeated(entries, (e) => e.key);
    if (twice) throw new CatalogueImportError(group, twice.key, 'key_taken', null);
  }

  let { draft, now } = await current();
  for (const e of file.families ?? []) {
    const was = now.families?.find((f) => f.key === e.key);
    if (was ? was.state === 'archived' || was.label === e.label : false) continue;
    await save('families', e.key, (at) =>
      editor.saveDraftFamily(operatorId, { ...at, adding: !was, key: e.key, label: e.label, ...extras(e.state, !was) }),
    );
  }

  ({ draft, now } = await current());
  for (const e of file.competencies ?? []) {
    const was = now.competencies?.find((c) => c.key === e.key);
    if (was && (was.state === 'archived' || same(withoutState(was), withoutState(e)))) continue;
    // A platform competency save replaces its skill links, so an edit sends back the ones it has; the skills in the
    // file then write their own.
    const skills = was
      ? draft.skills.flatMap((k) =>
          k.state === 'archived'
            ? []
            : k.links
                .filter((l) => l.packKey === null && nameKey(l.competency) === nameKey(was.name))
                .map((l) => ({ skill: k.key, importance: l.importance, role: l.role })),
        )
      : [];
    await save('competencies', e.key, (at) =>
      editor.saveDraftPlatformCompetency(operatorId, {
        ...at,
        ...withoutState(e),
        adding: !was,
        skills,
        ...extras(e.state, !was),
      }),
    );
  }

  // State moves. What others rest on is published before them (families and competencies, then job types) and archived
  // after them, and within skills and a kit the archives go first, so a file whose end state is valid is not refused on
  // the way. Each move is checked, not the end state: a file that publishes a draft job type and archives its live family
  // passes.
  // shortcut: a kit competency whose content changes is saved before the moves, so a fifth core draft edited in the file
  // that archives another is still refused (`core_limit`), as before; save contents after the archives if it matters.
  type Address = EntryStateInput extends infer I
    ? I extends unknown
      ? Omit<I, 'version' | 'revision' | 'to' | 'reason'>
      : never
    : never;
  const move = async (
    group: FileGroup,
    entry: string,
    from: EntryState | undefined,
    to: EntryState,
    address: Address,
  ) => {
    // Only an operator restores: a file from before the archive leaves the entry archived, as it leaves its content.
    if (from === undefined || from === to || from === 'archived') return;
    await save(group, entry, (at) =>
      editor.setEntryState(operatorId, { ...at, ...address, to, reason } as EntryStateInput),
    );
  };
  const moveFamilies = async (list: NonNullable<typeof file.families>) => {
    for (const e of list)
      await move('families', e.key, now.families?.find((f) => f.key === e.key)?.state, e.state, {
        entry: 'family',
        family: e.key,
      });
  };
  const moveCompetencies = async (list: NonNullable<typeof file.competencies>) => {
    for (const e of list)
      await move('competencies', e.key, now.competencies?.find((c) => c.key === e.key)?.state, e.state, {
        entry: 'platformCompetency',
        competency: e.key,
      });
  };
  // Families and competencies are published before the job type saves, which ask for both to be offered.
  ({ draft, now } = await current());
  await moveFamilies(live(file.families ?? []));
  await moveCompetencies(live(file.competencies ?? []));

  ({ draft, now } = await current());
  // The job types in order, with each one this import adds: the next new one goes after it.
  const order = draft.jobTypes.map((t) => ({ key: t.key, offered: isOffered(t) }));
  for (const e of file.jobTypes ?? []) {
    const was = now.jobTypes?.find((t) => t.key === e.key);
    if (was && (was.state === 'archived' || same(withoutState(was), withoutState(e)))) continue;
    // An existing job type keeps its place: the save places it by how many offered ones come before it. A new one
    // goes last.
    // shortcut: the last offered job type, when edited, goes after any archived one behind it (placeJobType puts a job
    // type before an offered one or last); give the save a "keep its place" option if that order line bothers operators.
    const index = order.findIndex((t) => t.key === e.key);
    const position = order.slice(0, index === -1 ? order.length : index).filter((t) => t.offered).length;
    if (index === -1) order.push({ key: e.key, offered: e.state !== 'draft' });
    await save('jobTypes', e.key, (at) =>
      editor.saveDraftJobType(operatorId, {
        ...at,
        adding: !was,
        key: e.key,
        label: e.label,
        evidence: e.evidence,
        competencies: e.defaults,
        ...(e.family !== null && { family: e.family }),
        position,
        ...extras(e.state, !was),
      }),
    );
  }

  for (const e of file.regions ?? []) {
    const was = now.regions?.find((r) => r.key === e.key);
    if (was ? was.state === 'archived' || was.label === e.label : false) continue;
    await save('regions', e.key, (at) =>
      editor.saveDraftRegion(operatorId, {
        ...at,
        previousKey: was ? e.key : null,
        key: e.key,
        label: e.label,
        ...extras(e.state, !was),
      }),
    );
  }

  for (const e of file.packs ?? []) {
    const was = now.packs?.find((p) => p.key === e.key);
    if (was ? was.state === 'archived' || was.label === e.label : false) continue;
    await save('packs', e.key, (at) =>
      editor.saveDraftPack(operatorId, {
        ...at,
        previousKey: was ? e.key : null,
        key: e.key,
        label: e.label,
        ...extras(e.state, !was),
      }),
    );
  }

  // A kit's competencies and hints are named by position in the draft; the file names them by name (and region).
  ({ draft, now } = await current());
  for (const pack of file.packs ?? []) {
    const stored = draft.packs.find((p) => p.key === pack.key);
    const twice =
      repeated(live(pack.competencies), competencyId) ??
      repeated(live(stored?.competencies ?? []), competencyId) ??
      repeated(live(pack.hints), hintId) ??
      repeated(live(stored?.hints ?? []), hintId);
    if (twice) throw new CatalogueImportError('packs', `${pack.key}: ${twice.name}`, 'name_taken', null);
    if (!stored || stored.state === 'archived') continue;
    const shown = now.packs?.find((p) => p.key === pack.key);
    for (const e of named(pack.competencies, competencyId)) {
      const index = stored.competencies.findIndex((c) => c.state !== 'archived' && competencyId(c) === competencyId(e));
      const was = shown?.competencies[index];
      // Same as it is: nothing to save. Archived in the file and already archived here: nothing either. Archived in
      // the file and unknown here: it is added, then archived below, so a skill of the file that links to it still fits.
      const gone = stored.competencies.some((c) => c.state === 'archived' && competencyId(c) === competencyId(e));
      if (was ? same(withoutState(was), withoutState(e)) : e.state === 'archived' && gone) continue;
      await save('packs', `${pack.key}: ${e.name}`, (at) =>
        editor.saveDraftCompetency(operatorId, {
          ...at,
          ...withoutState(e),
          // The save asks for all five levels and a needed level of 2 or 3, and says so when the file has less.
          levels: e.levels as DraftCompetencyInput['levels'],
          levelNeeded: e.levelNeeded as DraftCompetencyInput['levelNeeded'],
          packKey: pack.key,
          position: stored.competencies[index]?.position ?? null,
          ...extras(e.state, !was),
        }),
      );
    }
    for (const e of named(pack.hints, hintId)) {
      const index = stored.hints.findIndex((h) => h.state !== 'archived' && hintId(h) === hintId(e));
      const was = shown?.hints[index];
      const gone = stored.hints.some((h) => h.state === 'archived' && hintId(h) === hintId(e));
      if (was ? same(withoutState(was), withoutState(e)) : e.state === 'archived' && gone) continue;
      await save('packs', `${pack.key}: ${e.region}: ${e.name}`, (at) =>
        editor.saveDraftHint(operatorId, {
          ...at,
          ...withoutState(e),
          levels: e.levels as DraftHintInput['levels'],
          levelNeeded: e.levelNeeded as DraftHintInput['levelNeeded'],
          packKey: pack.key,
          position: stored.hints[index]?.position ?? null,
          ...extras(e.state, !was),
        }),
      );
    }
  }

  // Skills last: their links name competencies that now exist.
  ({ draft, now } = await current());
  for (const e of file.skills ?? []) {
    const was = now.skills?.find((k) => k.key === e.key);
    if (was && (was.state === 'archived' || same(withoutState(was), withoutState(e)))) continue;
    await save('skills', e.key, (at) =>
      editor.saveDraftSkill(operatorId, { ...at, ...withoutState(e), adding: !was, ...extras(e.state, !was) }),
    );
  }

  // Now that every content save is done, the other state moves, in the order described above.
  ({ draft, now } = await current());
  for (const e of [...onlyArchived(file.skills ?? []), ...live(file.skills ?? [])])
    await move('skills', e.key, now.skills?.find((k) => k.key === e.key)?.state, e.state, {
      entry: 'skill',
      skill: e.key,
    });
  for (const pack of file.packs ?? []) {
    const stored = draft.packs.find((p) => p.key === pack.key);
    if (!stored) continue;
    for (const e of named(pack.hints, hintId)) {
      const was = stored.hints.find((h) => h.state !== 'archived' && hintId(h) === hintId(e));
      if (was)
        await move('packs', `${pack.key}: ${e.region}: ${e.name}`, was.state, e.state, {
          entry: 'regionalHint',
          packKey: pack.key,
          region: e.region,
          position: was.position,
        });
    }
    const competencies = named(pack.competencies, competencyId);
    for (const e of [...onlyArchived(competencies), ...live(competencies)]) {
      const was = stored.competencies.find((c) => c.state !== 'archived' && competencyId(c) === competencyId(e));
      if (was)
        await move('packs', `${pack.key}: ${e.name}`, was.state, e.state, {
          entry: 'competency',
          packKey: pack.key,
          position: was.position,
        });
    }
    await move('packs', pack.key, stored.state, pack.state, { entry: 'pack', packKey: pack.key });
  }
  for (const e of file.regions ?? [])
    await move('regions', e.key, now.regions?.find((r) => r.key === e.key)?.state, e.state, {
      entry: 'region',
      region: e.key,
    });
  for (const e of file.jobTypes ?? [])
    await move('jobTypes', e.key, now.jobTypes?.find((t) => t.key === e.key)?.state, e.state, {
      entry: 'jobType',
      jobTypeKey: e.key,
    });
  await moveCompetencies(onlyArchived(file.competencies ?? []));
  await moveFamilies(onlyArchived(file.families ?? []));

  const view = await editor.getEditor();
  const changes = view.draft ? catalogueDiff(view.published, view.draft) : [];
  if (preview) throw new CatalogueImportPreview(changes);
  return changes;
}
