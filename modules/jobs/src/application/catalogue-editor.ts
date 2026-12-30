import type { NewPlatformEntry } from '@credalent/audit';
import {
  canMoveEntry,
  isArchived,
  isOffered,
  nameKey,
  type CodeAnchors,
  type EntryState,
} from '../domain/catalogue.ts';
import {
  MAX_SKILL_LINKS,
  assertCompetencyFits,
  assertFairCompetency,
  assertFairHint,
  assertFairRegion,
  defaultNames,
  draftPlatformCompetencySchema,
  type DraftPlatformCompetencyInput,
  CatalogueError,
  draftCompetencySchema,
  draftFamilySchema,
  draftHintSchema,
  draftJobTypeSchema,
  draftPackSchema,
  draftRegionSchema,
  draftRoleFamilySchema,
  draftSkillSchema,
  addSkillAliasSchema,
  assertFairSkill,
  assertSkillFits,
  assertStands,
  entryStateSchema,
  findDuplicate,
  isHintNewInDraft,
  isNewInDraft,
  isRegionNewInDraft,
  placeJobType,
  retireEntrySchema,
  type CatalogueDraft,
  type CatalogueEditorView,
  type DraftCompetencyInput,
  type DraftFamilyInput,
  type DraftHintInput,
  type DraftJobTypeInput,
  type DraftPackInput,
  type DraftRegionInput,
  type DraftRoleFamilyInput,
  type DraftSkillInput,
  type AddSkillAliasInput,
  type EntryStateInput,
  type RetireEntryInput,
} from '../domain/catalogue-draft.ts';
import { normaliseAlias, repeatedAlias, type CatalogueSkill, type SkillAlias } from '../domain/skills.ts';

/** One transaction's view of the catalogue tables; the platform audit write joins it. */
export type DraftStore = {
  /** The latest published version and the open draft, read after `lockDraft`. */
  read(): Promise<CatalogueEditorView>;
  /** The open draft's row, locked for this transaction; null when none is open. */
  lockDraft(): Promise<{ version: number; revision: number; revisedBy: string | null } | null>;
  /** Copies published version `from` into a new draft numbered `to`, created by `operatorId` at `createdAt`. */
  createDraft(from: number, to: number, operatorId: string, createdAt: Date): Promise<void>;
  /** One more revision, by `operatorId`. */
  touch(version: number, operatorId: string, at: Date): Promise<void>;
  /** Inserts the pack at the end, or updates `previousKey`'s label and key, moving its entries with it. */
  putPack(version: number, previousKey: string | null, pack: { key: string; label: string }): Promise<void>;
  /** Inserts the competency at the pack's end (`position` null) or updates it; returns its position. */
  /** Inserts or updates the pack competency; a rename carries its skill links, and `skills`, when given, replace them. */
  putCompetency(
    version: number,
    input: Omit<DraftCompetencyInput, 'revision' | 'version'> & { previousName: string | null },
  ): Promise<number>;
  /** Inserts the hint at the end of its pack's region (`position` null) or updates it; returns its position. */
  putHint(version: number, input: Omit<DraftHintInput, 'revision' | 'version'>): Promise<number>;
  /** Inserts the region at the end, or updates `previousKey`'s label and key, moving its hints with it. */
  putRegion(version: number, previousKey: string | null, region: { key: string; label: string }): Promise<void>;
  /** Inserts the family at the end (`adding`) or updates its English label (AIV-P1-556). */
  putFamily(version: number, adding: boolean, family: { key: string; label: string }): Promise<void>;
  /** Places the job type in `family`. */
  setRoleFamily(version: number, jobTypeKey: string, family: string): Promise<void>;
  /** Replaces the skill's row (inserted at the end when `adding`) and its aliases and links with the saved ones (AIV-P1-558). */
  putSkill(version: number, input: Omit<CatalogueSkill, 'state'> & { adding: boolean }): Promise<void>;
  /** The name of the review-queue proposal while it is pending, else null. */
  pendingProposal(id: string): Promise<string | null>;
  /** Settles a pending proposal; false when it was not pending (decided meanwhile). */
  decideProposal(
    id: string,
    decision: { status: 'approved' | 'merged'; operatorId: string; at: Date; reason: string; skillKey: string },
  ): Promise<boolean>;
  /** Whether any catalogue version, the draft included, holds this job type key. */
  jobTypeKeyUsed(key: string): Promise<boolean>;
  /**
   * Inserts (`adding`) or updates the job type's English texts, default competencies (with their names as starters)
   * and code anchors, then orders the job types as `order`.
   */
  putJobType(
    version: number,
    input: Pick<DraftJobTypeInput, 'adding' | 'key' | 'label' | 'evidence' | 'competencies'> & {
      starters: readonly string[];
      codeAnchors: Readonly<Record<string, CodeAnchors>>;
    },
    order: readonly string[],
  ): Promise<void>;
  /**
   * Inserts or updates the platform competency and replaces its skill links with `skills`. On a rename
   * (`previousName` differs) its job types' starters and code anchors and the links naming it move to the new name.
   */
  putPlatformCompetency(
    version: number,
    input: Omit<DraftPlatformCompetencyInput, 'revision' | 'version' | 'draft' | 'duplicateReason' | 'reason'> & {
      previousName: string | null;
    },
  ): Promise<void>;
  /** Sets the entry's lifecycle state. */
  setState(version: number, entry: DraftEntry, state: EntryState): Promise<void>;
  /** Deletes the entry; a pack with its competencies and hints, a region with its hints. */
  remove(version: number, entry: DraftEntry): Promise<void>;
  recordPlatform(entry: NewPlatformEntry): Promise<void>;
};

/** A retire or remove target without the save's version and revision. */
export type DraftEntry =
  | { entry: 'pack'; packKey: string }
  | { entry: 'competency'; packKey: string; position: number }
  | { entry: 'regionalHint'; packKey: string; region: string; position: number }
  | { entry: 'jobType'; jobTypeKey: string }
  | { entry: 'region'; region: string }
  | { entry: 'family'; family: string }
  | { entry: 'skill'; skill: string }
  | { entry: 'platformCompetency'; competency: string };

export type CatalogueEditorPorts = {
  inTransaction<T>(work: (store: DraftStore) => Promise<T>): Promise<T>;
  /** One repeatable-read, read-only snapshot, for the page's read. */
  inSnapshot<T>(work: (store: DraftStore) => Promise<T>): Promise<T>;
  now: () => Date;
};

/**
 * Locks the draft and refuses a save made on another draft or an older revision; returns the draft and what to audit
 * with it.
 */
export const begin = async (
  store: Pick<DraftStore, 'lockDraft' | 'read'>,
  { version, revision }: { version: number; revision: number },
) => {
  const draft = await store.lockDraft();
  if (!draft) throw new CatalogueError('no_draft');
  if (draft.version !== version || draft.revision !== revision)
    throw new CatalogueError('stale', { by: draft.revisedBy });
  const view = await store.read();
  if (!view.draft) throw new CatalogueError('no_draft');
  return { ...view, draft: view.draft, version: draft.version, next: draft.revision + 1 };
};
/**
 * A competency links a skill once, and only one of the draft's skills that is not archived. A link the skill does not
 * hold yet is refused when the skill is at its limit, since the skill's own form could then never be saved.
 */
const assertLinkable = (
  draft: { skills: readonly Pick<CatalogueSkill, 'key' | 'state' | 'links'>[] },
  links: readonly { skill: string }[],
  at: { packKey: string | null; name: string },
) => {
  if (new Set(links.map((l) => l.skill)).size !== links.length)
    throw new CatalogueError('link_twice', { field: 'skills' });
  for (const { skill } of links) {
    const found = draft.skills.find((k) => k.key === skill);
    if (!found || isArchived(found)) throw new CatalogueError('link_target', { field: 'skills' });
    const elsewhere = found.links.filter((l) => l.packKey !== at.packKey || nameKey(l.competency) !== nameKey(at.name));
    if (elsewhere.length >= MAX_SKILL_LINKS) throw new CatalogueError('link_limit', { field: 'skills' });
  }
};
/** Refuses a new or renamed entry that reads like another unless the operator gave a reason to go on. */
const assertNotDuplicate = (
  existing: readonly { id: string; name: string; aliases?: readonly string[] }[],
  name: string,
  self: string | null,
  renamed: boolean,
  reason: string | undefined,
  field: 'name' | 'label',
  same?: (text: string) => string,
) => {
  const found = renamed && !reason ? findDuplicate(existing, name, self, same) : undefined;
  // A competency's id is `<kit>:<position>`, so its head says which kit holds the match.
  if (found)
    throw new CatalogueError('duplicate', {
      field,
      duplicateOf: found.name,
      ...(found.id.includes(':') && { duplicateIn: found.id.split(':')[0] ?? '' }),
    });
};
/** The entry a retire or state change names, in the draft; undefined when it is not there. */
const findEntry = (draft: CatalogueDraft, entry: DraftEntry): { state: EntryState } | undefined => {
  if (entry.entry === 'jobType') return draft.jobTypes.find((t) => t.key === entry.jobTypeKey);
  if (entry.entry === 'region') return draft.regions.find((r) => r.key === entry.region);
  if (entry.entry === 'family') return draft.families.find((f) => f.key === entry.family);
  if (entry.entry === 'skill') return draft.skills.find((k) => k.key === entry.skill);
  if (entry.entry === 'platformCompetency') return draft.competencies.find((c) => c.key === entry.competency);
  const pack = draft.packs.find((p) => p.key === entry.packKey);
  if (entry.entry === 'pack') return pack;
  if (entry.entry === 'competency') return pack?.competencies.find((c) => c.position === entry.position);
  return pack?.hints.find((h) => h.region === entry.region && h.position === entry.position);
};
/**
 * The state a save sets: 'draft' for a new entry saved as a draft, 'published' for a draft entry saved with `draft: false`
 * (the same save publishes it); null leaves it as it is.
 */
const savedState = (adding: boolean, before: { state: EntryState } | null | undefined, asDraft: boolean | undefined) =>
  adding ? (asDraft ? 'draft' : null) : before?.state === 'draft' && asDraft === false ? 'published' : null;
/** The audit values of a draft entry a save published. */
const movedToPublished = (state: EntryState | null) =>
  state === 'published' ? { fromState: 'draft', toState: 'published' } : {};
const audit = (
  operatorId: string,
  action: NewPlatformEntry['action'],
  after: Record<string, string | number>,
  note?: string,
) => ({
  actorId: operatorId,
  action,
  after,
  // The reason an operator gave to add something that looks like another entry (AIV-P1-555).
  ...(note && { note }),
});

/**
 * The catalogue draft's use cases (ADR-013 points 3 to 6, 11 and 14). The operator id comes from the session through
 * `platformOperator()`, never from the form. Every save names the revision it read; a newer one refuses it (`stale`),
 * and the audit entry is the last write of its transaction.
 */
export function catalogueEditor({ inTransaction, inSnapshot, now }: CatalogueEditorPorts) {
  return {
    getEditor: (): Promise<CatalogueEditorView> => inSnapshot((store) => store.read()),

    /** "Start a draft": a copy of the latest published version. At most one draft is open (`draft_open`). */
    openDraft: (operatorId: string): Promise<void> =>
      inTransaction(async (store) => {
        if (await store.lockDraft()) throw new CatalogueError('draft_open');
        const { published } = await store.read();
        const version = published.version + 1;
        await store.createDraft(published.version, version, operatorId, now());
        await store.recordPlatform(
          audit(operatorId, 'catalogue.draft_opened', {
            catalogueVersion: version,
            publishedVersion: published.version,
          }),
        );
      }),

    /** Adds a pack, or edits its label; its key only while it is new in the draft (`key_fixed`), never to one in use. */
    saveDraftPack: async (operatorId: string, raw: DraftPackInput): Promise<void> => {
      const input = draftPackSchema.parse(raw);
      return inTransaction(async (store) => {
        const { draft, published, version, next } = await begin(store, input);
        const { previousKey, key } = input;
        const before = previousKey === null ? null : draft.packs.find((p) => p.key === previousKey);
        if (before === undefined) throw new CatalogueError('not_found');
        if (isArchived(before)) throw new CatalogueError('entry_retired');
        if (previousKey !== key) {
          if (previousKey !== null && !isNewInDraft(published, previousKey))
            throw new CatalogueError('key_fixed', { field: 'key' });
          // The draft holds every key ever published (retired, never deleted), so this also refuses reuse.
          if (draft.packs.some((p) => p.key === key)) throw new CatalogueError('key_taken', { field: 'key' });
        }
        assertNotDuplicate(
          draft.packs.map((p) => ({ id: p.key, name: p.label.en })),
          input.label,
          previousKey,
          before?.label.en !== input.label,
          input.duplicateReason,
          'label',
        );
        await store.touch(version, operatorId, now());
        await store.putPack(version, previousKey, { key, label: input.label });
        const state = savedState(previousKey === null, before, input.draft);
        if (state) await store.setState(version, { entry: 'pack', packKey: key }, state);
        await store.recordPlatform(
          audit(
            operatorId,
            previousKey === null ? 'catalogue.entry_added' : 'catalogue.entry_edited',
            {
              catalogueVersion: version,
              revision: next,
              entry: 'pack',
              packKey: key,
              ...movedToPublished(state),
            },
            input.duplicateReason,
          ),
        );
      });
    },

    /** Adds or edits a pack competency after the fairness check (ADR-013 point 11) and the core limit. */
    saveDraftCompetency: async (operatorId: string, raw: DraftCompetencyInput): Promise<void> => {
      const parsed = draftCompetencySchema.parse(raw);
      const {
        revision: _revision,
        version: _version,
        draft: asDraft,
        duplicateReason,
        // The version's publish reason, read by catalogueLive: kept out of putCompetency/putHint and the fairness checks.
        reason: _reason,
        ...input
      } = parsed;
      assertFairCompetency(input);
      return inTransaction(async (store) => {
        const { draft, version, next } = await begin(store, parsed);
        const pack = draft.packs.find((p) => p.key === input.packKey);
        const before = pack?.competencies.find((c) => c.position === input.position);
        if (!pack || (input.position !== null && !before)) throw new CatalogueError('not_found');
        if (isArchived(pack)) throw new CatalogueError('pack_retired');
        if (isArchived(before)) throw new CatalogueError('entry_retired');
        assertCompetencyFits(draft, pack, parsed, before?.appliesTo ?? []);
        assertLinkable(draft, input.skills ?? [], { packKey: pack.key, name: before?.name ?? input.name });
        assertNotDuplicate(
          draft.packs.flatMap((p) => p.competencies.map((c) => ({ id: `${p.key}:${c.position}`, name: c.name }))),
          input.name,
          before ? `${pack.key}:${before.position}` : null,
          before?.name !== input.name,
          duplicateReason,
          'name',
        );
        // Skill links name a kit competency by its kit and name, so two in one kit never take the same name,
        // whatever the reason given to the duplicate warning above (AIV-P1-686).
        if (
          before?.name !== input.name &&
          pack.competencies.some((c) => c.position !== input.position && nameKey(c.name) === nameKey(input.name))
        )
          throw new CatalogueError('name_taken', { field: 'name' });
        await store.touch(version, operatorId, now());
        const position = await store.putCompetency(version, { ...input, previousName: before?.name ?? null });
        const state = savedState(input.position === null, before, asDraft);
        if (state) await store.setState(version, { entry: 'competency', packKey: pack.key, position }, state);
        await store.recordPlatform(
          audit(
            operatorId,
            input.position === null ? 'catalogue.entry_added' : 'catalogue.entry_edited',
            {
              catalogueVersion: version,
              revision: next,
              entry: 'competency',
              packKey: pack.key,
              position,
              ...movedToPublished(state),
            },
            duplicateReason,
          ),
        );
      });
    },

    /**
     * Adds or edits a pack's regional hint (AIV-P2-046) after the residency and fairness checks: always desirable, for
     * a region of the draft that is not retired, on job types the draft offers.
     */
    saveDraftHint: async (operatorId: string, raw: DraftHintInput): Promise<void> => {
      const parsed = draftHintSchema.parse(raw);
      const {
        revision: _revision,
        version: _version,
        draft: asDraft,
        duplicateReason,
        // The version's publish reason, read by catalogueLive: kept out of putCompetency/putHint and the fairness checks.
        reason: _reason,
        ...input
      } = parsed;
      assertFairHint(input);
      return inTransaction(async (store) => {
        const { draft, version, next } = await begin(store, parsed);
        const pack = draft.packs.find((p) => p.key === input.packKey);
        const region = draft.regions.find((r) => r.key === input.region);
        const before = pack?.hints.find((h) => h.region === input.region && h.position === input.position);
        if (!pack || !region || isArchived(region) || (input.position !== null && !before))
          throw new CatalogueError('not_found');
        if (isArchived(pack)) throw new CatalogueError('pack_retired');
        if (isArchived(before)) throw new CatalogueError('entry_retired');
        // A hint has no core, so this checks its job types only; a retired one it already had stays on it.
        assertCompetencyFits(draft, pack, { ...parsed, core: [] }, before?.appliesTo ?? []);
        assertNotDuplicate(
          // A hint's name repeats across packs and regions on purpose: only the same pack and region is a duplicate.
          pack.hints
            .filter((h) => h.region === region.key)
            .map((h) => ({ id: `${pack.key}:${h.region}:${h.position}`, name: h.name })),
          input.name,
          before ? `${pack.key}:${before.region}:${before.position}` : null,
          before?.name !== input.name,
          duplicateReason,
          'name',
        );
        await store.touch(version, operatorId, now());
        const position = await store.putHint(version, input);
        const state = savedState(input.position === null, before, asDraft);
        if (state)
          await store.setState(
            version,
            { entry: 'regionalHint', packKey: pack.key, region: region.key, position },
            state,
          );
        await store.recordPlatform(
          audit(
            operatorId,
            input.position === null ? 'catalogue.entry_added' : 'catalogue.entry_edited',
            {
              catalogueVersion: version,
              revision: next,
              entry: 'regionalHint',
              packKey: pack.key,
              region: region.key,
              position,
              ...movedToPublished(state),
            },
            duplicateReason,
          ),
        );
      });
    },

    /**
     * Adds a region, or edits its label (AIV-P2-059); its key only while it is new in the draft (`key_fixed`), never to
     * one the draft holds (`key_taken`). The label is market knowledge, never a residency (`fairness_region`).
     */
    saveDraftRegion: async (operatorId: string, raw: DraftRegionInput): Promise<void> => {
      const input = draftRegionSchema.parse(raw);
      assertFairRegion(input);
      return inTransaction(async (store) => {
        const { draft, published, version, next } = await begin(store, input);
        const { previousKey, key } = input;
        const before = previousKey === null ? null : draft.regions.find((r) => r.key === previousKey);
        if (before === undefined) throw new CatalogueError('not_found');
        if (isArchived(before)) throw new CatalogueError('entry_retired');
        if (previousKey !== key) {
          if (previousKey !== null && !isRegionNewInDraft(published, previousKey))
            throw new CatalogueError('key_fixed', { field: 'key' });
          // The draft holds every region ever published (retired, never deleted), so this also refuses reuse.
          if (draft.regions.some((r) => r.key === key)) throw new CatalogueError('key_taken', { field: 'key' });
        }
        assertNotDuplicate(
          draft.regions.map((r) => ({ id: r.key, name: r.label.en })),
          input.label,
          previousKey,
          before?.label.en !== input.label,
          input.duplicateReason,
          'label',
        );
        await store.touch(version, operatorId, now());
        await store.putRegion(version, previousKey, { key, label: input.label });
        const state = savedState(previousKey === null, before, input.draft);
        if (state) await store.setState(version, { entry: 'region', region: key }, state);
        await store.recordPlatform(
          audit(
            operatorId,
            previousKey === null ? 'catalogue.entry_added' : 'catalogue.entry_edited',
            {
              catalogueVersion: version,
              revision: next,
              entry: 'region',
              region: key,
              ...movedToPublished(state),
            },
            input.duplicateReason,
          ),
        );
      });
    },

    /**
     * Adds a job type, or edits its English label, evidence and starters, and places it in the Add a job list. Its key
     * is never reused (ADR-013 point 5); its starters pass the fairness check. A new job type is in no pack until the
     * competency form adds it, so the core limit holds.
     */
    saveDraftJobType: async (operatorId: string, raw: DraftJobTypeInput): Promise<void> => {
      const input = draftJobTypeSchema.parse(raw);
      return inTransaction(async (store) => {
        const { draft, version, next } = await begin(store, input);
        const before = draft.jobTypes.find((t) => t.key === input.key);
        // Fairness was checked when each competency was saved; the names are copied, never typed here.
        const starters = defaultNames(draft, input.competencies);
        if (input.adding) {
          // Every version, not only the draft: a key any version still holds is never reused, retired ones included.
          if (await store.jobTypeKeyUsed(input.key)) throw new CatalogueError('key_taken', { field: 'key' });
        } else if (!before) throw new CatalogueError('not_found');
        else if (isArchived(before)) throw new CatalogueError('entry_retired');
        if (input.family !== undefined && !draft.families.some((f) => f.key === input.family && isOffered(f)))
          throw new CatalogueError('family');
        assertNotDuplicate(
          draft.jobTypes.map((t) => ({ id: t.key, name: t.label.en })),
          input.label,
          input.key,
          input.adding || before?.label.en !== input.label,
          input.duplicateReason,
          'label',
        );
        const state = savedState(input.adding, before, input.draft);
        // Publishing a draft by saving it rests on what the state change checks, the family kept or sent included.
        if (state === 'published')
          assertStands(
            {
              ...draft,
              jobTypes: draft.jobTypes.map((t) =>
                t.key === input.key ? { ...t, family: input.family ?? t.family, defaults: input.competencies } : t,
              ),
            },
            { entry: 'jobType', jobTypeKey: input.key },
            state,
          );
        await store.touch(version, operatorId, now());
        // Code anchors follow a starter by name: one no default keeps would fail the publish check (validCodeAnchors).
        const codeAnchors = Object.fromEntries(
          Object.entries(before?.codeAnchors ?? {}).filter(([name]) =>
            starters.some((n) => nameKey(n) === nameKey(name)),
          ),
        );
        await store.putJobType(
          version,
          { ...input, starters, codeAnchors },
          placeJobType(draft.jobTypes, input.key, input.position),
        );
        if (input.family !== undefined) await store.setRoleFamily(version, input.key, input.family);
        if (state) await store.setState(version, { entry: 'jobType', jobTypeKey: input.key }, state);
        await store.recordPlatform(
          audit(
            operatorId,
            input.adding ? 'catalogue.entry_added' : 'catalogue.entry_edited',
            {
              catalogueVersion: version,
              revision: next,
              entry: 'jobType',
              jobTypeKey: input.key,
              ...movedToPublished(state),
            },
            input.duplicateReason,
          ),
        );
      });
    },

    /**
     * Adds or edits a platform competency with the skills linked to it, after the fairness check (ADR-013 point 11).
     * Its name is unique among platform competencies (`name_taken`): job types and skill links name it. A rename
     * carries its job types' defaults, code anchors and skill links with it, in the same version.
     */
    saveDraftPlatformCompetency: async (operatorId: string, raw: DraftPlatformCompetencyInput): Promise<void> => {
      const parsed = draftPlatformCompetencySchema.parse(raw);
      const { revision: _r, version: _v, draft: asDraft, duplicateReason, reason: _reason, ...input } = parsed;
      assertFairCompetency(input);
      return inTransaction(async (store) => {
        const { draft, version, next } = await begin(store, parsed);
        const before = draft.competencies.find((c) => c.key === input.key);
        if (input.adding && before) throw new CatalogueError('key_taken', { field: 'key' });
        if (!input.adding && !before) throw new CatalogueError('not_found');
        if (isArchived(before)) throw new CatalogueError('entry_retired');
        if (draft.competencies.some((c) => c.key !== input.key && nameKey(c.name) === nameKey(input.name)))
          throw new CatalogueError('name_taken', { field: 'name' });
        assertLinkable(draft, input.skills, { packKey: null, name: before?.name ?? input.name });
        // A pack competency or a skill of that name is a near duplicate worth a reason; another platform one is not allowed.
        assertNotDuplicate(
          draft.packs.flatMap((p) => p.competencies.map((c) => ({ id: `${p.key}:${c.position}`, name: c.name }))),
          input.name,
          null,
          input.adding || before?.name !== input.name,
          duplicateReason,
          'name',
        );
        await store.touch(version, operatorId, now());
        await store.putPlatformCompetency(version, { ...input, previousName: before?.name ?? null });
        const state = savedState(input.adding, before, asDraft);
        if (state) await store.setState(version, { entry: 'platformCompetency', competency: input.key }, state);
        await store.recordPlatform(
          audit(
            operatorId,
            input.adding ? 'catalogue.entry_added' : 'catalogue.entry_edited',
            {
              catalogueVersion: version,
              revision: next,
              entry: 'platformCompetency',
              competency: input.key,
              ...movedToPublished(state),
            },
            duplicateReason,
          ),
        );
      });
    },

    /**
     * Adds a job family, or edits its English label (AIV-P1-556). Its key is never reused: the draft holds every family
     * ever published (archived, never deleted).
     */
    saveDraftFamily: async (operatorId: string, raw: DraftFamilyInput): Promise<void> => {
      const input = draftFamilySchema.parse(raw);
      return inTransaction(async (store) => {
        const { draft, version, next } = await begin(store, input);
        const before = draft.families.find((f) => f.key === input.key);
        if (input.adding && before) throw new CatalogueError('key_taken', { field: 'key' });
        if (!input.adding && !before) throw new CatalogueError('not_found');
        if (isArchived(before)) throw new CatalogueError('entry_retired');
        assertNotDuplicate(
          draft.families.map((f) => ({ id: f.key, name: f.label.en })),
          input.label,
          input.key,
          input.adding || before?.label.en !== input.label,
          input.duplicateReason,
          'label',
        );
        await store.touch(version, operatorId, now());
        await store.putFamily(version, input.adding, input);
        if (input.adding && input.draft) await store.setState(version, { entry: 'family', family: input.key }, 'draft');
        await store.recordPlatform(
          audit(
            operatorId,
            input.adding ? 'catalogue.entry_added' : 'catalogue.entry_edited',
            { catalogueVersion: version, revision: next, entry: 'family', family: input.key },
            input.duplicateReason,
          ),
        );
      });
    },

    /**
     * Adds or edits a skill with its aliases and its links to competencies (AIV-P1-558): fairness first, then the key,
     * aliases, links and a name that reads like another skill's name or alias (a reason lets it through). With
     * `proposalId` the same save approves that review-queue proposal, with the save's reason.
     */
    saveDraftSkill: async (operatorId: string, raw: DraftSkillInput): Promise<void> => {
      const parsed = draftSkillSchema.parse(raw);
      const {
        revision: _revision,
        version: _version,
        draft: asDraft,
        duplicateReason,
        reason,
        proposalId,
        ...input
      } = parsed;
      assertFairSkill(input);
      return inTransaction(async (store) => {
        const { draft, version, next } = await begin(store, parsed);
        const before = draft.skills.find((k) => k.key === input.key);
        if (input.adding && before) throw new CatalogueError('key_taken', { field: 'key' });
        if (!input.adding && !before) throw new CatalogueError('not_found');
        if (isArchived(before)) throw new CatalogueError('entry_retired');
        assertSkillFits(draft, input, before?.links);
        assertNotDuplicate(
          draft.skills.map((k) => ({ id: k.key, name: k.name, aliases: k.aliases.map((a) => a.alias) })),
          input.name,
          input.key,
          input.adding || before?.name !== input.name,
          duplicateReason,
          'name',
          normaliseAlias,
        );
        const state = savedState(input.adding, before, asDraft);
        // A draft published by this save may not read like a live skill unless a reason says why: both would answer
        // `ambiguous` (resolveSkill).
        if (state === 'published')
          assertNotDuplicate(
            draft.skills
              .filter(isOffered)
              .map((k) => ({ id: k.key, name: k.name, aliases: k.aliases.map((a) => a.alias) })),
            input.name,
            input.key,
            true,
            duplicateReason,
            'name',
            normaliseAlias,
          );
        await store.touch(version, operatorId, now());
        await store.putSkill(version, input);
        if (state) await store.setState(version, { entry: 'skill', skill: input.key }, state);
        await store.recordPlatform(
          audit(
            operatorId,
            input.adding ? 'catalogue.entry_added' : 'catalogue.entry_edited',
            {
              catalogueVersion: version,
              revision: next,
              entry: 'skill',
              skillKey: input.key,
              ...movedToPublished(state),
            },
            duplicateReason,
          ),
        );
        if (proposalId && reason) {
          const settled = await store.decideProposal(proposalId, {
            status: 'approved',
            operatorId,
            at: now(),
            reason,
            skillKey: input.key,
          });
          if (!settled) throw new CatalogueError('not_found');
          await store.recordPlatform({
            actorId: operatorId,
            action: 'skill_proposal.approved',
            subject: { type: 'skill_proposal', id: proposalId },
            note: reason,
            after: { catalogueVersion: version, entry: 'skill', skillKey: input.key },
          });
        }
      });
    },

    /**
     * Merges a pending review-queue proposal into a skill (AIV-P1-558): the proposed name becomes one of its aliases,
     * with no context. Refused when the skill already reads that way (`alias_taken`).
     */
    addSkillAlias: async (operatorId: string, raw: AddSkillAliasInput): Promise<void> => {
      const input = addSkillAliasSchema.parse(raw);
      return inTransaction(async (store) => {
        const { draft, version, next } = await begin(store, input);
        const skill = draft.skills.find((k) => k.key === input.skillKey);
        const name = await store.pendingProposal(input.proposalId);
        if (!skill || name === null) throw new CatalogueError('not_found');
        if (isArchived(skill)) throw new CatalogueError('entry_retired');
        const aliases: SkillAlias[] = [...skill.aliases, { alias: name, context: null }];
        if (repeatedAlias(skill.name, aliases)) throw new CatalogueError('alias_taken');
        await store.touch(version, operatorId, now());
        await store.putSkill(version, { ...skill, adding: false, aliases: [...aliases] });
        await store.recordPlatform(
          audit(operatorId, 'catalogue.entry_edited', {
            catalogueVersion: version,
            revision: next,
            entry: 'skill',
            skillKey: skill.key,
          }),
        );
        const settled = await store.decideProposal(input.proposalId, {
          status: 'merged',
          operatorId,
          at: now(),
          reason: input.reason,
          skillKey: skill.key,
        });
        if (!settled) throw new CatalogueError('not_found');
        await store.recordPlatform({
          actorId: operatorId,
          action: 'skill_proposal.merged',
          subject: { type: 'skill_proposal', id: input.proposalId },
          note: input.reason,
          after: { catalogueVersion: version, entry: 'skill', skillKey: skill.key },
        });
      });
    },

    /** Places a job type, as a role, in an offered family (AIV-P1-556); jobs keep their job type key, so nothing else moves. */
    saveDraftRoleFamily: async (operatorId: string, raw: DraftRoleFamilyInput): Promise<void> => {
      const input = draftRoleFamilySchema.parse(raw);
      return inTransaction(async (store) => {
        const { draft, version, next } = await begin(store, input);
        const role = draft.jobTypes.find((t) => t.key === input.jobTypeKey);
        if (!role) throw new CatalogueError('not_found');
        if (isArchived(role)) throw new CatalogueError('entry_retired');
        const family = draft.families.find((f) => f.key === input.family);
        if (!family || !isOffered(family)) throw new CatalogueError('family');
        await store.touch(version, operatorId, now());
        await store.setRoleFamily(version, role.key, family.key);
        await store.recordPlatform(
          audit(operatorId, 'catalogue.entry_edited', {
            catalogueVersion: version,
            revision: next,
            entry: 'jobType',
            jobTypeKey: role.key,
            family: family.key,
          }),
        );
      });
    },

    /**
     * Retires a pack, competency, job type, region or regional hint a published version holds, or removes one new in this draft (ADR-013
     * point 6). Returns which it did.
     */
    retireDraftEntry: async (operatorId: string, raw: RetireEntryInput): Promise<'retired' | 'removed'> => {
      const parsed = retireEntrySchema.parse(raw);
      const { revision: _revision, version: _version, ...entry } = parsed;
      return inTransaction(async (store) => {
        const { draft, published, version, next } = await begin(store, parsed);
        let removed: boolean;
        if (entry.entry === 'jobType') {
          const target = draft.jobTypes.find((t) => t.key === entry.jobTypeKey);
          if (!target) throw new CatalogueError('not_found');
          if (isArchived(target)) throw new CatalogueError('entry_retired');
          removed = !published.jobTypes.some((t) => t.key === entry.jobTypeKey);
          // A removed key must leave no pack entry pointing at it; a retired one stays readable, so it may.
          const used = draft.packs.some((p) =>
            [...p.competencies, ...p.hints].some((c) => c.appliesTo.includes(entry.jobTypeKey)),
          );
          if (removed && used) throw new CatalogueError('job_type_in_use');
        } else if (entry.entry === 'region') {
          const target = draft.regions.find((r) => r.key === entry.region);
          if (!target) throw new CatalogueError('not_found');
          if (isArchived(target)) throw new CatalogueError('entry_retired');
          // A retired region keeps its row and hints; recruiters keep it until publish (ADR-013 point 16).
          removed = isRegionNewInDraft(published, entry.region);
        } else {
          const position = entry.entry === 'competency' ? entry.position : undefined;
          const pack = draft.packs.find((p) => p.key === entry.packKey);
          const target =
            entry.entry === 'regionalHint'
              ? pack?.hints.find((h) => h.region === entry.region && h.position === entry.position)
              : position === undefined
                ? pack
                : pack?.competencies.find((c) => c.position === position);
          if (!target) throw new CatalogueError('not_found');
          // A retired region's hints stay as they are until publish, like the region (AIV-P2-059).
          const regionRetired =
            entry.entry === 'regionalHint' && draft.regions.some((r) => r.key === entry.region && isArchived(r));
          if (isArchived(target) || regionRetired) throw new CatalogueError('entry_retired');
          if (entry.entry !== 'pack' && isArchived(pack)) throw new CatalogueError('pack_retired');
          removed =
            entry.entry === 'regionalHint'
              ? isHintNewInDraft(published, entry.packKey, entry.region, entry.position)
              : isNewInDraft(published, entry.packKey, position);
        }
        await store.touch(version, operatorId, now());
        await (removed ? store.remove(version, entry) : store.setState(version, entry, 'archived'));
        await store.recordPlatform(
          audit(operatorId, removed ? 'catalogue.entry_removed' : 'catalogue.entry_retired', {
            catalogueVersion: version,
            revision: next,
            ...entry,
          }),
        );
        return removed ? 'removed' : 'retired';
      });
    },

    /**
     * Moves an entry along its lifecycle (AIV-P1-555): draft to published or archived, published to deprecated or
     * archived, deprecated back to published or on to archived, archived back to draft (restore, AIV-P2-244; never a
     * region or a hint); `bad_state` otherwise. A restore or a publish is refused when what the entry rests on is gone
     * (`assertStands`). The reason goes in the audit entry. Jobs that use the entry keep it: they hold its name and the
     * version they were seeded from.
     */
    setEntryState: async (operatorId: string, raw: EntryStateInput): Promise<void> => {
      const parsed = entryStateSchema.parse(raw);
      const { revision: _revision, version: _version, to, reason, ...entry } = parsed;
      return inTransaction(async (store) => {
        const { draft, version, next } = await begin(store, parsed);
        const target = findEntry(draft, entry);
        if (!target) throw new CatalogueError('not_found');
        if (!canMoveEntry(target.state, to)) throw new CatalogueError('bad_state');
        // A retired region or hint stays retired: restore is not for them (owner, 30 Dec 2026).
        if (isArchived(target) && (entry.entry === 'region' || entry.entry === 'regionalHint'))
          throw new CatalogueError('bad_state');
        // SAFETY: mutation check: removed this call -> "Restore as a draft only, refused while what it rests on is gone" failed
        // (catalogue-restore.test.ts)
        if ((target.state === 'archived' || target.state === 'draft') && to !== 'archived')
          assertStands(draft, entry, to);
        // As retire: nothing moves under an archived kit, and a hint under an archived region stays as it is.
        const pack = 'packKey' in entry ? draft.packs.find((p) => p.key === entry.packKey) : undefined;
        if (entry.entry !== 'pack' && isArchived(pack)) throw new CatalogueError('pack_retired');
        if (entry.entry === 'regionalHint' && draft.regions.some((r) => r.key === entry.region && isArchived(r)))
          throw new CatalogueError('entry_retired');
        // A job type default must stay offered (deprecated is offered): remove it from the job types before archiving.
        if (
          entry.entry === 'platformCompetency' &&
          to === 'archived' &&
          draft.jobTypes.some((t) => !isArchived(t) && t.defaults.some((d) => d.competency === entry.competency))
        )
          throw new CatalogueError('competency_in_use');
        await store.touch(version, operatorId, now());
        await store.setState(version, entry, to);
        await store.recordPlatform({
          ...audit(operatorId, 'catalogue.entry_edited', {
            catalogueVersion: version,
            revision: next,
            fromState: target.state,
            toState: to,
            ...entry,
          }),
          note: reason,
        });
      });
    },
  };
}
