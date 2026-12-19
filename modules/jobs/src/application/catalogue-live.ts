import { CatalogueError } from '../domain/catalogue-draft.ts';
import { catalogueDiff, diffCounts } from '../domain/catalogue-diff.ts';
import { catalogueEditor, type DraftStore } from './catalogue-editor.ts';
import type { PublishStore } from './catalogue-publish.ts';

// Save is live (AIV-P2-136, ADR-013 amendment): each master data save copies the published version, applies the one
// change and publishes it, in one transaction. No eval gates it; the fairness checks of each save still do. Nothing is deleted: an entry
// leaves by a state change (archived), so jobs and rubrics that use it keep it.

export const LIVE_REASON = 'Saved in master data';

export type LiveStore = DraftStore &
  Pick<PublishStore, 'publish' | 'discard'> & {
    /** One save at a time, so the second finds the version moved on (`stale`). Held until commit. */
    lockCatalogue(): Promise<void>;
  };

type Editor = ReturnType<typeof catalogueEditor>;
export type LiveEditor = Pick<
  Editor,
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
  | 'setEntryState'
>;

/** The editor's saves, each live at once. `input.version` is the published version the page showed. */
export function catalogueLive({
  inTransaction,
  now,
}: {
  inTransaction<T>(work: (store: LiveStore) => Promise<T>): Promise<T>;
  now: () => Date;
}): LiveEditor {
  const live =
    <I extends { version: number; revision: number; reason?: string | undefined }, R>(
      save: (editor: Editor) => (operatorId: string, input: I) => Promise<R>,
    ) =>
    (operatorId: string, input: I): Promise<R> =>
      inTransaction(async (store) => {
        await store.lockCatalogue();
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
  return {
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
}
