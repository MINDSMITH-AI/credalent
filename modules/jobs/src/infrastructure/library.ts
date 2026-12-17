import type { Tx } from '@credalent/db/client';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { LibraryStore } from '../application/library.ts';
import {
  DEFAULT_POLICY,
  type EvidencePolicy,
  type Levels,
  type LibraryDefinition,
  type RoleTemplate,
} from '../domain/library.ts';
import type { Seniority } from '../domain/seniority.ts';
import { libraryDefinition, roleTemplate, workspaceLibrary } from './schema.ts';

const toDefinition = (r: typeof libraryDefinition.$inferSelect): LibraryDefinition => ({
  id: r.id,
  kind: r.kind,
  mode: r.mode,
  packKey: r.packKey,
  key: r.key,
  name: r.name,
  category: r.category,
  description: r.description,
  levels: [r.level1, r.level2, r.level3, r.level4, r.level5] satisfies Levels,
  indicators: r.indicators,
  negativeIndicators: r.negativeIndicators,
  aliases: r.aliases,
  updatedAt: r.updatedAt,
});

const definitionColumns = (d: Omit<LibraryDefinition, 'id' | 'updatedAt'>) => ({
  kind: d.kind,
  mode: d.mode,
  packKey: d.packKey,
  key: d.key,
  name: d.name,
  category: d.category,
  description: d.description,
  level1: d.levels[0],
  level2: d.levels[1],
  level3: d.levels[2],
  level4: d.levels[3],
  level5: d.levels[4],
  indicators: d.indicators ? [...d.indicators] : null,
  negativeIndicators: d.negativeIndicators ? [...d.negativeIndicators] : null,
  aliases: d.aliases ? [...d.aliases] : null,
});

const toTemplate = (r: typeof roleTemplate.$inferSelect): RoleTemplate => ({
  id: r.id,
  name: r.name,
  // role_template_seniority_check keeps the pair one of SENIORITY_LEVELS'.
  seniority:
    r.seniorityTrack && r.seniorityLevel ? ({ track: r.seniorityTrack, level: r.seniorityLevel } as Seniority) : null,
  competencies: r.competencies,
  skills: r.skills,
  updatedAt: r.updatedAt,
});

const templateColumns = (t: Omit<RoleTemplate, 'id' | 'updatedAt'>) => ({
  name: t.name,
  seniorityTrack: t.seniority?.track ?? null,
  seniorityLevel: t.seniority?.level ?? null,
  competencies: [...t.competencies],
  skills: [...t.skills],
});

const mine = (workspaceId: string, table: typeof libraryDefinition | typeof roleTemplate) =>
  eq(table.workspaceId, workspaceId);

/**
 * The library store over a workspace-scoped transaction. The `workspace_id` filter here is the first layer; row-level
 * security on the transaction's settings is the second (ADR-005). Nothing here reaches a platform catalogue table.
 */
export function libraryStore(tx: Tx): LibraryStore {
  return {
    async library(workspaceId) {
      const [row] = await tx.select().from(workspaceLibrary).where(eq(workspaceLibrary.workspaceId, workspaceId));
      // The check constraints keep both lists to POLICY_KINDS and NEVER_ASKED.
      return row
        ? {
            revision: row.revision,
            policy: { askByDefault: row.askByDefault, neverAsk: row.neverAsk } as EvidencePolicy,
          }
        : null;
    },
    async bump(workspaceId, userId, at, policy) {
      const set = policy ? { askByDefault: policy.askByDefault, neverAsk: policy.neverAsk } : {};
      const [row] = await tx
        .insert(workspaceLibrary)
        .values({
          workspaceId,
          revision: 1,
          ...(policy ?? { askByDefault: DEFAULT_POLICY.askByDefault, neverAsk: DEFAULT_POLICY.neverAsk }),
          updatedAt: at,
          updatedBy: userId,
        })
        .onConflictDoUpdate({
          target: workspaceLibrary.workspaceId,
          set: { ...set, revision: sql`${workspaceLibrary.revision} + 1`, updatedAt: at, updatedBy: userId },
        })
        .returning({ revision: workspaceLibrary.revision });
      return row?.revision ?? 1;
    },
    async definitions(workspaceId) {
      const rows = await tx
        .select()
        .from(libraryDefinition)
        .where(mine(workspaceId, libraryDefinition))
        .orderBy(asc(libraryDefinition.name), asc(libraryDefinition.id));
      return rows.map(toDefinition);
    },
    async definitionById(workspaceId, id) {
      const [row] = await tx
        .select()
        .from(libraryDefinition)
        .where(and(mine(workspaceId, libraryDefinition), eq(libraryDefinition.id, id)));
      return row ? toDefinition(row) : null;
    },
    async definitionByRef(workspaceId, ref) {
      const [row] = await tx
        .select()
        .from(libraryDefinition)
        .where(
          and(
            mine(workspaceId, libraryDefinition),
            eq(libraryDefinition.kind, ref.kind),
            eq(libraryDefinition.packKey, ref.packKey),
            eq(libraryDefinition.key, ref.key),
          ),
        );
      return row ? toDefinition(row) : null;
    },
    async insertDefinition(workspaceId, userId, definition) {
      await tx.insert(libraryDefinition).values({
        ...definitionColumns(definition),
        id: definition.id,
        workspaceId,
        updatedAt: definition.updatedAt,
        updatedBy: userId,
      });
    },
    async updateDefinition(workspaceId, userId, definition) {
      await tx
        .update(libraryDefinition)
        .set({ ...definitionColumns(definition), updatedAt: definition.updatedAt, updatedBy: userId })
        .where(and(mine(workspaceId, libraryDefinition), eq(libraryDefinition.id, definition.id)));
    },
    async deleteDefinition(workspaceId, id) {
      await tx.delete(libraryDefinition).where(and(mine(workspaceId, libraryDefinition), eq(libraryDefinition.id, id)));
    },
    async templates(workspaceId) {
      const rows = await tx
        .select()
        .from(roleTemplate)
        .where(mine(workspaceId, roleTemplate))
        .orderBy(asc(roleTemplate.name), asc(roleTemplate.id));
      return rows.map(toTemplate);
    },
    async templateById(workspaceId, id) {
      const [row] = await tx
        .select()
        .from(roleTemplate)
        .where(and(mine(workspaceId, roleTemplate), eq(roleTemplate.id, id)));
      return row ? toTemplate(row) : null;
    },
    async insertTemplate(workspaceId, userId, template) {
      await tx.insert(roleTemplate).values({
        ...templateColumns(template),
        id: template.id,
        workspaceId,
        updatedAt: template.updatedAt,
        updatedBy: userId,
      });
    },
    async updateTemplate(workspaceId, userId, template) {
      await tx
        .update(roleTemplate)
        .set({ ...templateColumns(template), updatedAt: template.updatedAt, updatedBy: userId })
        .where(and(mine(workspaceId, roleTemplate), eq(roleTemplate.id, template.id)));
    },
    async deleteTemplate(workspaceId, id) {
      await tx.delete(roleTemplate).where(and(mine(workspaceId, roleTemplate), eq(roleTemplate.id, id)));
    },
  };
}
