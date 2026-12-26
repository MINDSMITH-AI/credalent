import type { Tx } from '@credalent/db';
import { CatalogueError } from '../domain/catalogue-draft.ts';
import { catalogueDiff, diffCounts } from '../domain/catalogue-diff.ts';
import { catalogueEditor, type DraftStore } from './catalogue-editor.ts';
import { applyCatalogueFile, CatalogueImportPreview, type CatalogueImportInput } from './catalogue-import.ts';
import type { CatalogueChange } from '../domain/catalogue-diff.ts';
import type { PublishStore } from './catalogue-publish.ts';

// Save is live (AIV-P2-136, ADR-013 amendment): each master data save copies the published version, applies the one
// change and publishes it, in one transaction. No eval gates it; the fairness checks of each save still do. Nothing is deleted: an entry
// leaves by a state change (archived), so jobs and rubrics that use it keep it.

export const LIVE_REASON = 'Saved in master data';
/** Stands in for the operator's reason while a preview runs; the preview's transaction is rolled back, so it is never stored. */
const PREVIEW_REASON = 'Catalogue import preview';

export type LiveStore = DraftStore &
  Pick<PublishStore, 'publish' | 'discard'> & {
    /** One save at a time, so the second finds the version moved on (`stale`). Held until commit. */
    lockCatalogue(): Promise<void>;
  };

type Editor = ReturnType<typeof catalogueEditor>;
/** Runs in the save's transaction, before its writes: another module's own guard on it (AIV-P2-200). Throwing refuses the save. */
type Alongside = (tx: Tx) => Promise<void>;
type Live<Save> = Save extends (operatorId: string, input: infer I) => Promise<infer R>
  ? (operatorId: string, input: I, alongside?: Alongside) => Promise<R>
  : never;
type LiveSave =
  | 'saveDraftPack'
  | 'saveDraftCompetency'
  | 'saveDraftHint'
  | 'saveDraftRegion'
  | 'saveDraftJobType'
  | 'saveDraftFamily'
  | 'saveDraftRoleFamily'
  | 'saveDraftSkill'
  | 'saveDraftPlatformCompetency'
  | 'addSkillAlias'
  | 'setEntryState';
export type LiveEditor = { [K in LiveSave]: Live<Editor[K]> } & {
  /** Applies a catalogue file as one new version with the operator's reason (AIV-P1-567): all of it or none. */
  importCatalogue(
    operatorId: string,
    input: Omit<CatalogueImportInput, 'preview'>,
    alongside?: Alongside,
  ): Promise<readonly CatalogueChange[]>;
  /** What `importCatalogue` would change, with nothing saved: the same saves, rolled back. */
  previewCatalogueImport(
    operatorId: string,
    input: Pick<CatalogueImportInput, 'version' | 'file'>,
  ): Promise<readonly CatalogueChange[]>;
  /**
   * What one of the saves above would change against the published version, with nothing saved: the same save, run to
   * the point of publishing and rolled back, so no version, audit entry or event is left (AIV-P2-200). Throws the
   * save's own refusal (`CatalogueError`, `CatalogueImportError`), `no_changes` included.
   */
  dryRun<K extends LiveSave | 'importCatalogue'>(
    save: K,
    operatorId: string,
    input: Parameters<LiveEditor[K]>[1],
  ): Promise<readonly CatalogueChange[]>;
};

/** Ends a dry run: carries what the save would change, and rolls its transaction back. */
class DryRun extends Error {
  readonly changes: readonly CatalogueChange[];
  constructor(changes: readonly CatalogueChange[]) {
    super('Catalogue save dry run');
    this.changes = changes;
  }
}

/** The editor's saves, each live at once. `input.version` is the published version the page showed. */
export function catalogueLive({
  inTransaction,
  now,
}: {
  inTransaction<T>(work: (store: LiveStore, tx: Tx) => Promise<T>): Promise<T>;
  now: () => Date;
}): LiveEditor {
  const live =
    <I extends { version: number; revision: number; reason?: string | undefined }, R>(
      save: (editor: Editor) => (operatorId: string, input: I) => Promise<R>,
    ) =>
    (operatorId: string, input: I, alongside?: Alongside, dry = false): Promise<R> =>
      inTransaction(async (store, tx) => {
        await store.lockCatalogue();
        await alongside?.(tx);
        // A draft left from before save went live: it was never published, so it is dropped.
        const leftover = await store.lockDraft();
        if (leftover) {
          await store.discard(leftover.version);
          await store.recordPlatform({
            actorId: operatorId,
            action: 'catalogue.draft_discarded',
            note: LIVE_REASON,
            after: { catalogueVersion: leftover.version, revision: leftover.revision },
          });
        }
        const { published } = await store.read();
        if (published.version !== input.version) throw new CatalogueError('stale');
        const editor = catalogueEditor({
          inTransaction: (work) => work(store),
          inSnapshot: (work) => work(store),
          now,
        });
        await editor.openDraft(operatorId);
        const version = published.version + 1;
        const result = await save(editor)(operatorId, { ...input, version, revision: 0 });
        const { draft } = await store.read();
        if (!draft) throw new CatalogueError('no_draft');
        const changes = catalogueDiff(published, draft);
        // Saved as it already was: no empty version in the history. Throwing rolls the whole transaction back.
        if (changes.length === 0) throw new CatalogueError('no_changes');
        // SAFETY: a dry run ends here, before the publish, by throwing: the transaction rolls back with every write above.
        if (dry) throw new DryRun(changes);
        const reason = input.reason ?? LIVE_REASON;
        await store.publish(version, { operatorId, at: now(), reason });
        await store.recordPlatform({
          actorId: operatorId,
          action: 'catalogue.published',
          note: reason,
          after: {
            catalogueVersion: version,
            publishedVersion: published.version,
            revision: draft.revision,
            ...diffCounts(changes),
          },
        });
        return result;
      });
  const importCatalogue = live(
    (editor) => (operatorId: string, input: CatalogueImportInput) => applyCatalogueFile(editor, operatorId, input),
  );
  const saves = {
    importCatalogue,
    saveDraftPack: live((e) => e.saveDraftPack),
    saveDraftCompetency: live((e) => e.saveDraftCompetency),
    saveDraftHint: live((e) => e.saveDraftHint),
    saveDraftRegion: live((e) => e.saveDraftRegion),
    saveDraftJobType: live((e) => e.saveDraftJobType),
    saveDraftFamily: live((e) => e.saveDraftFamily),
    saveDraftRoleFamily: live((e) => e.saveDraftRoleFamily),
    saveDraftSkill: live((e) => e.saveDraftSkill),
    saveDraftPlatformCompetency: live((e) => e.saveDraftPlatformCompetency),
    addSkillAlias: live((e) => e.addSkillAlias),
    setEntryState: live((e) => e.setEntryState),
  };
  type Run = (operatorId: string, input: never, alongside: undefined, dry: true) => Promise<unknown>;
  return {
    ...saves,
    importCatalogue: (operatorId, input, alongside) => importCatalogue(operatorId, input, alongside),
    previewCatalogueImport: (operatorId, { version, file }) =>
      importCatalogue(operatorId, { version, revision: 0, file, reason: PREVIEW_REASON, preview: true }).catch(
        (error: unknown) => (error instanceof CatalogueImportPreview ? error.changes : Promise.reject(error)),
      ),
    // `save` picks the function its input belongs to, which TypeScript cannot follow through the index.
    dryRun: (save, operatorId, input) =>
      (saves[save] as Run)(operatorId, input as never, undefined, true).then(
        () => Promise.reject(new Error('a dry run must not save')),
        (error: unknown) => (error instanceof DryRun ? error.changes : Promise.reject(error)),
      ),
  };
}
