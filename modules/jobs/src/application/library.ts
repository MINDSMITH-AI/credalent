import type { NewEntry } from '@credalent/audit';
import type { Tx } from '@credalent/db';
import type { Action, WorkspaceContext } from '@credalent/workspaces';
import { isOffered, nameKey, type CatalogueVersion } from '../domain/catalogue.ts';
import {
  assertSafeOverride,
  DEFAULT_POLICY,
  definitionInputSchema,
  evidencePolicySchema,
  LibraryError,
  platformEntries,
  repeatedTemplateEntry,
  resolveDefinition,
  templateInputSchema,
  toFields,
  type DefinitionInput,
  type DefinitionMode,
  type DefinitionRef,
  type EvidencePolicy,
  type EvidencePolicyInput,
  type LibraryDefinition,
  type ParsedDefinitionInput,
  type PlatformDefinition,
  type ResolvedDefinition,
  type RoleTemplate,
  type TemplateInput,
} from '../domain/library.ts';
import type { SkillCategory } from '../domain/skills.ts';

/**
 * The library store over one workspace-scoped transaction. Every method filters by `workspaceId`; row-level security on
 * the transaction's `app.workspace_id` is the second layer (ADR-005). It reaches no platform catalogue table.
 */
export type LibraryStore = {
  /** The workspace's library row (revision and evidence policy), or null before its first save. */
  library(workspaceId: string): Promise<{ revision: number; policy: EvidencePolicy } | null>;
  /** Counts one save: makes the library row at revision 1 or adds 1, and with `policy` sets it; returns the revision. */
  bump(workspaceId: string, userId: string, at: Date, policy?: EvidencePolicy): Promise<number>;
  definitions(workspaceId: string): Promise<LibraryDefinition[]>;
  definitionById(workspaceId: string, id: string): Promise<LibraryDefinition | null>;
  definitionByRef(workspaceId: string, ref: DefinitionRef): Promise<LibraryDefinition | null>;
  insertDefinition(workspaceId: string, userId: string, definition: LibraryDefinition): Promise<void>;
  updateDefinition(workspaceId: string, userId: string, definition: LibraryDefinition): Promise<void>;
  deleteDefinition(workspaceId: string, id: string): Promise<void>;
  templates(workspaceId: string): Promise<RoleTemplate[]>;
  templateById(workspaceId: string, id: string): Promise<RoleTemplate | null>;
  insertTemplate(workspaceId: string, userId: string, template: RoleTemplate): Promise<void>;
  updateTemplate(workspaceId: string, userId: string, template: RoleTemplate): Promise<void>;
  deleteTemplate(workspaceId: string, id: string): Promise<void>;
};

export type LibraryPorts = {
  storeFor(tx: Tx): LibraryStore;
  authorize(ctx: WorkspaceContext, action: Action): Promise<void>;
  /** The latest published catalogue, read in `ctx.tx`. */
  publishedCatalogue(ctx: WorkspaceContext): Promise<CatalogueVersion>;
  /** The audit contract's `record` in `ctx.tx`; always the last write before commit (AGENTS.md 3.6). */
  audit(ctx: WorkspaceContext, entry: NewEntry): Promise<void>;
  newId(): string;
  now(): Date;
};

/** One skill or competency as the workspace sees it, with where each field came from. */
export type LibraryEntry = DefinitionRef & {
  readonly name: string;
  /** A competency's pack, by its English label; null for a skill. */
  readonly packLabel: string | null;
  /** A skill's category; null for a competency. */
  readonly category: SkillCategory | null;
  /** `platform`: no workspace definition; otherwise how the workspace's definition relates to the platform's. */
  readonly origin: 'platform' | DefinitionMode;
  /** The workspace definition's id; null for a platform entry the workspace left alone. */
  readonly definitionId: string | null;
  /** The platform entry an `extends` or `overrides` named is no longer offered: the definition stays, to be removed. */
  readonly orphan: boolean;
  readonly definition: ResolvedDefinition;
};

/** What a workspace's jobs and pages read: the platform catalogue with the workspace's library on top. */
export type Library = {
  readonly catalogueVersion: number;
  /** The library revision a job created now would pin; null while the workspace has saved nothing. */
  readonly revision: number | null;
  readonly policy: EvidencePolicy;
  readonly skills: readonly LibraryEntry[];
  readonly competencies: readonly LibraryEntry[];
  readonly templates: readonly RoleTemplate[];
};

export type DefinitionTarget = { id: string } | DefinitionRef;

/** The form's view of one definition: what the workspace saved, beside what the platform says. */
export type DefinitionView = {
  readonly ref: DefinitionRef;
  readonly name: string;
  readonly definition: LibraryDefinition | null;
  readonly platform: (PlatformDefinition & { packLabel: string | null; category: SkillCategory | null }) | null;
};

/** A template's competency as Add a job's draft takes it. */
export type TemplateDraftCompetency = {
  readonly name: string;
  readonly evidenceExpected: string;
  readonly weightPercent: number;
  readonly levelNeeded: number;
  readonly type: 'mandatory' | 'desirable';
};

const refKey = (r: DefinitionRef) => `${r.kind}:${r.packKey}:${r.key}`;

const parse = <T>(result: { success: true; data: T } | { success: false }): T => {
  if (!result.success) throw new LibraryError('invalid');
  return result.data;
};

/** The offered platform skill or competency a ref names, or undefined. */
const platformFor = (catalogue: CatalogueVersion, ref: DefinitionRef) => {
  const { skills, competencies } = platformEntries(catalogue);
  return [...skills, ...competencies].find((p) => refKey(p.ref) === refKey(ref));
};

export function libraryUseCases(ports: LibraryPorts) {
  const { storeFor, authorize, publishedCatalogue, audit, newId, now } = ports;

  /** A save: counts it, then audits it last (AGENTS.md 3.6). */
  const saved = async (
    ctx: WorkspaceContext,
    entry: Pick<NewEntry, 'action' | 'subject'> & { after?: Record<string, string | number | boolean | null> },
    policy?: EvidencePolicy,
  ) => {
    const revision = await storeFor(ctx.tx).bump(ctx.workspaceId, ctx.userId, now(), policy);
    await audit(ctx, { ...entry, after: { ...entry.after, revision } });
  };

  return {
    async getLibrary(ctx: WorkspaceContext): Promise<Library> {
      await authorize(ctx, 'library.read');
      const store = storeFor(ctx.tx);
      const catalogue = await publishedCatalogue(ctx);
      const library = await store.library(ctx.workspaceId);
      const definitions = await store.definitions(ctx.workspaceId);
      const templates = await store.templates(ctx.workspaceId);
      const platform = platformEntries(catalogue);
      // A private definition never overrides: if the platform later offers its key, the platform entry stands apart from it.
      const mine = new Map(definitions.filter((d) => d.mode !== 'new').map((d) => [refKey(d), d]));
      const offered = new Set([...platform.skills, ...platform.competencies].map((p) => refKey(p.ref)));
      const entry = (p: (typeof platform.skills)[number] | (typeof platform.competencies)[number]): LibraryEntry => {
        const d = mine.get(refKey(p.ref)) ?? null;
        return {
          ...p.ref,
          name: p.name,
          packLabel: p.packLabel,
          category: p.category,
          origin: d?.mode ?? 'platform',
          definitionId: d?.id ?? null,
          orphan: false,
          definition: resolveDefinition(p.definition, d),
        };
      };
      // A definition whose platform entry left the catalogue is kept and shown, so an admin can remove it.
      const own = (kind: 'skill' | 'competency') =>
        definitions
          .filter((d) => d.kind === kind && (d.mode === 'new' || !offered.has(refKey(d))))
          .map((d): LibraryEntry => ({
            kind: d.kind,
            packKey: d.packKey,
            key: d.key,
            name: d.name,
            packLabel: null,
            category: d.category,
            origin: d.mode,
            definitionId: d.id,
            orphan: d.mode !== 'new',
            definition: resolveDefinition(null, { ...d, mode: 'new' }),
          }));
      return {
        catalogueVersion: catalogue.version,
        revision: library?.revision ?? null,
        policy: library?.policy ?? DEFAULT_POLICY,
        skills: [...platform.skills.map(entry), ...own('skill')],
        competencies: [...platform.competencies.map(entry), ...own('competency')],
        templates,
      };
    },

    /** The role templates, by name: what Add a job offers to start from. Admins and recruiters. */
    async listTemplates(ctx: WorkspaceContext): Promise<{ id: string; name: string }[]> {
      await authorize(ctx, 'library.read');
      return (await storeFor(ctx.tx).templates(ctx.workspaceId)).map(({ id, name }) => ({ id, name }));
    },

    /** By id (null when the workspace holds no such definition: 404 for another's) or by the platform entry it names. */
    async getDefinition(ctx: WorkspaceContext, target: DefinitionTarget): Promise<DefinitionView | null> {
      await authorize(ctx, 'library.read');
      const store = storeFor(ctx.tx);
      const definition =
        'id' in target
          ? await store.definitionById(ctx.workspaceId, target.id)
          : await store.definitionByRef(ctx.workspaceId, target);
      if ('id' in target && !definition) return null;
      const ref: DefinitionRef | undefined = definition ?? ('id' in target ? undefined : target);
      if (!ref) return null;
      const catalogue = await publishedCatalogue(ctx);
      const platform = platformFor(catalogue, ref);
      if (!definition && !platform) return null;
      return {
        ref: { kind: ref.kind, packKey: ref.packKey, key: ref.key },
        name: definition?.name ?? platform?.name ?? ref.key,
        definition,
        platform: platform
          ? { ...platform.definition, packLabel: platform.packLabel, category: platform.category }
          : null,
      };
    },

    /**
     * Admins (`library.manage`). Makes or changes a workspace definition: the identity fields (kind, mode, the platform
     * entry or the key) are fixed once saved. An override that would remove a platform negative indicator is refused
     * (`LibraryError('negative_indicators')`), and nothing here can write a platform definition.
     */
    async saveDefinition(ctx: WorkspaceContext, input: DefinitionInput): Promise<LibraryDefinition> {
      await authorize(ctx, 'library.manage');
      const store = storeFor(ctx.tx);
      const posted = parse(definitionInputSchema.safeParse(input));
      const existing = posted.id ? await store.definitionById(ctx.workspaceId, posted.id) : null;
      if (posted.id && !existing) throw new LibraryError('not_found');
      const catalogue = await publishedCatalogue(ctx);
      const identity = existing ?? posted;
      const platform = identity.mode === 'new' ? undefined : platformFor(catalogue, identity);
      // The stored identity wins over the posted one, and the content is checked against it.
      const merged: ParsedDefinitionInput = parse(
        definitionInputSchema.safeParse({
          ...posted,
          kind: identity.kind,
          mode: identity.mode,
          packKey: identity.packKey,
          key: identity.key,
          category: identity.category,
          name: identity.mode === 'new' ? posted.name : (platform?.name ?? identity.name),
        }),
      );
      if (merged.mode !== 'new' && !platform) throw new LibraryError('platform_not_found');
      if (
        merged.mode === 'new' &&
        !existing &&
        merged.kind === 'skill' &&
        catalogue.skills.some((s) => s.key === merged.key)
      )
        throw new LibraryError('key_taken');
      // shortcut: concurrent creates with one key fall to the unique index (`library_definition_ref_key`) and surface as a failed save, not `key_taken`; map that unique violation to `key_taken` if admins hit it.
      if (!existing && (await store.definitionByRef(ctx.workspaceId, merged))) throw new LibraryError('key_taken');
      const fields = toFields(merged);
      if (platform) assertSafeOverride(platform.definition, fields);
      const definition: LibraryDefinition = {
        id: existing?.id ?? newId(),
        kind: merged.kind,
        packKey: merged.packKey,
        key: merged.key,
        name: merged.name,
        category: merged.category,
        ...fields,
        updatedAt: now(),
      };
      if (existing) await store.updateDefinition(ctx.workspaceId, ctx.userId, definition);
      else await store.insertDefinition(ctx.workspaceId, ctx.userId, definition);
      await saved(ctx, {
        action: existing ? 'library.definition_edited' : 'library.definition_created',
        subject: { type: 'library_definition', id: definition.id },
        after: { kind: definition.kind, mode: definition.mode, key: definition.key },
      });
      return definition;
    },

    /** Admins. Removes a workspace definition; refused while a role template still names a private one (`in_use`). */
    async deleteDefinition(ctx: WorkspaceContext, id: string): Promise<void> {
      await authorize(ctx, 'library.manage');
      const store = storeFor(ctx.tx);
      const existing = await store.definitionById(ctx.workspaceId, id);
      if (!existing) throw new LibraryError('not_found');
      if (existing.mode === 'new') {
        const used = (await store.templates(ctx.workspaceId)).some((t) =>
          existing.kind === 'skill'
            ? t.skills.some((s) => s.source === 'workspace' && s.key === existing.key)
            : t.competencies.some((c) => c.source === 'workspace' && c.key === existing.key),
        );
        if (used) throw new LibraryError('in_use');
      }
      await store.deleteDefinition(ctx.workspaceId, id);
      await saved(ctx, {
        action: 'library.definition_deleted',
        subject: { type: 'library_definition', id },
        after: { kind: existing.kind, mode: existing.mode, key: existing.key },
      });
    },

    /** Null when the workspace holds no such template. */
    async getTemplate(ctx: WorkspaceContext, id: string): Promise<RoleTemplate | null> {
      await authorize(ctx, 'library.read');
      return storeFor(ctx.tx).templateById(ctx.workspaceId, id);
    },

    /** Admins. Every competency and skill the template names must be offered by the catalogue or be a private one of the workspace. */
    async saveTemplate(ctx: WorkspaceContext, input: TemplateInput): Promise<RoleTemplate> {
      await authorize(ctx, 'library.manage');
      const store = storeFor(ctx.tx);
      const posted = parse(templateInputSchema.safeParse(input));
      if (repeatedTemplateEntry(posted)) throw new LibraryError('invalid');
      const existing = posted.id ? await store.templateById(ctx.workspaceId, posted.id) : null;
      if (posted.id && !existing) throw new LibraryError('not_found');
      const templates = await store.templates(ctx.workspaceId);
      if (templates.some((t) => t.id !== posted.id && t.name === posted.name)) throw new LibraryError('duplicate_name');
      const catalogue = await publishedCatalogue(ctx);
      const known = async (ref: DefinitionRef, source: 'platform' | 'workspace') =>
        source === 'platform'
          ? platformFor(catalogue, ref) !== undefined
          : (await store.definitionByRef(ctx.workspaceId, { ...ref, packKey: '' }))?.mode === 'new';
      for (const c of posted.competencies)
        if (
          !(await known(
            { kind: 'competency', packKey: c.source === 'platform' ? c.packKey : '', key: c.key },
            c.source,
          ))
        )
          throw new LibraryError('template_ref');
      for (const s of posted.skills)
        if (!(await known({ kind: 'skill', packKey: '', key: s.key }, s.source)))
          throw new LibraryError('template_ref');
      const template: RoleTemplate = {
        id: existing?.id ?? newId(),
        name: posted.name,
        seniority: posted.seniority,
        competencies: posted.competencies,
        skills: posted.skills,
        updatedAt: now(),
      };
      if (existing) await store.updateTemplate(ctx.workspaceId, ctx.userId, template);
      else await store.insertTemplate(ctx.workspaceId, ctx.userId, template);
      await saved(ctx, {
        action: existing ? 'library.template_edited' : 'library.template_created',
        subject: { type: 'role_template', id: template.id },
        after: { competencies: template.competencies.length, skills: template.skills.length },
      });
      return template;
    },

    async deleteTemplate(ctx: WorkspaceContext, id: string): Promise<void> {
      await authorize(ctx, 'library.manage');
      const store = storeFor(ctx.tx);
      if (!(await store.templateById(ctx.workspaceId, id))) throw new LibraryError('not_found');
      await store.deleteTemplate(ctx.workspaceId, id);
      await saved(ctx, { action: 'library.template_deleted', subject: { type: 'role_template', id } });
    },

    /**
     * Admins and recruiters (`library.read`): the template's competencies as the rows of Add a job's draft, resolved
     * against the catalogue and the library now: a platform competency carries the workspace's own wording where it overrides or extends it. Saves and approves nothing: the recruiter reviews the draft and saves
     * it as the job's first, unapproved rubric. `skipped` counts competencies no longer offered. Null for no such template.
     * Skills are kept on the template; they reach a rubric with AIV-P1-560.
     */
    async templateDraft(
      ctx: WorkspaceContext,
      id: string,
    ): Promise<{ name: string; competencies: TemplateDraftCompetency[]; skipped: number } | null> {
      await authorize(ctx, 'library.read');
      const store = storeFor(ctx.tx);
      const template = await store.templateById(ctx.workspaceId, id);
      if (!template) return null;
      const catalogue = await publishedCatalogue(ctx);
      const found = catalogue.packs
        .filter(isOffered)
        .flatMap((pack) => pack.competencies.filter(isOffered).map((c) => ({ packKey: pack.key, c })));
      const competencies: TemplateDraftCompetency[] = [];
      for (const t of template.competencies) {
        let name: string | undefined;
        let evidenceExpected: string | undefined;
        if (t.source === 'platform') {
          const platform = found.find((f) => f.packKey === t.packKey && nameKey(f.c.name) === t.key)?.c;
          const ref = { kind: 'competency', packKey: t.packKey, key: t.key } as const;
          const entry = platformFor(catalogue, ref);
          const mine = await store.definitionByRef(ctx.workspaceId, ref);
          name = platform?.name;
          // The workspace's own wording wins, through the resolver the library read uses; with none, the platform's evidence text.
          evidenceExpected =
            entry && mine && mine.mode !== 'new'
              ? resolveDefinition(entry.definition, mine).description
              : platform?.evidence;
        } else {
          const own = await store.definitionByRef(ctx.workspaceId, { kind: 'competency', packKey: '', key: t.key });
          name = own?.name;
          evidenceExpected = own?.description ?? undefined;
        }
        if (name && evidenceExpected)
          competencies.push({
            name,
            evidenceExpected,
            weightPercent: t.weightPercent,
            levelNeeded: t.levelNeeded,
            type: t.type,
          });
      }
      return { name: template.name, competencies, skipped: template.competencies.length - competencies.length };
    },

    /** Admins. Which evidence kinds the workspace asks for by default and which it never asks for (proprietary code and confidential material always). */
    async savePolicy(ctx: WorkspaceContext, input: EvidencePolicyInput): Promise<EvidencePolicy> {
      await authorize(ctx, 'library.manage');
      const policy = parse(evidencePolicySchema.safeParse(input));
      await saved(
        ctx,
        {
          action: 'library.policy_changed',
          subject: { type: 'workspace_library', id: ctx.workspaceId },
          after: { asked: policy.askByDefault.length, refused: policy.neverAsk.length },
        },
        policy,
      );
      return policy;
    },
  };
}
