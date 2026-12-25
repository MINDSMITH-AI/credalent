import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { and, eq, getTableColumns, getTableName, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { DraftStore } from '../application/catalogue-editor.ts';
import { readCatalogueVersion } from './catalogue.ts';
import {
  catalogueFamily,
  catalogueJobType,
  cataloguePack,
  cataloguePackCompetency,
  catalogueRegion,
  catalogueRegionalHint,
  catalogueSkill,
  catalogueSkillAlias,
  catalogueSkillLink,
  catalogueVersion,
  catalogueCompetency,
  catalogueJobTypeCompetency,
  skillProposal,
} from './schema.ts';
import { nameKey } from '../domain/catalogue.ts';
import { normaliseAlias } from '../domain/skills.ts';

// The tables a draft copies from the published version, parents before children (foreign keys). Every column but
// `version` is copied, read from the Drizzle schema, so a column a later ticket adds is copied too.
const COPIED = [
  catalogueFamily,
  catalogueJobType,
  catalogueRegion,
  cataloguePack,
  cataloguePackCompetency,
  catalogueRegionalHint,
  catalogueSkill,
  catalogueSkillAlias,
  catalogueSkillLink,
  catalogueCompetency,
  catalogueJobTypeCompetency,
];

// A pack's children: its competencies and regional hints.
const children = [cataloguePackCompetency, catalogueRegionalHint] as const;
const isDraft = eq(catalogueVersion.status, 'draft');
const setEnglish = (column: AnyPgColumn, text: string) => sql`jsonb_set(${column}, '{en}', to_jsonb(${text}::text))`;

const competency = (version: number, packKey: string, position: number) =>
  and(
    eq(cataloguePackCompetency.version, version),
    eq(cataloguePackCompetency.packKey, packKey),
    eq(cataloguePackCompetency.position, position),
  );
const hint = (version: number, packKey: string, region: string, position: number) =>
  and(
    eq(catalogueRegionalHint.version, version),
    eq(catalogueRegionalHint.packKey, packKey),
    eq(catalogueRegionalHint.region, region),
    eq(catalogueRegionalHint.position, position),
  );
const pack = (version: number, key: string) => and(eq(cataloguePack.version, version), eq(cataloguePack.key, key));
const jobType = (version: number, key: string) =>
  and(eq(catalogueJobType.version, version), eq(catalogueJobType.key, key));
const familyRow = (version: number, key: string) =>
  and(eq(catalogueFamily.version, version), eq(catalogueFamily.key, key));
const skillRow = (version: number, key: string) =>
  and(eq(catalogueSkill.version, version), eq(catalogueSkill.key, key));
const regionRow = (version: number, key: string) =>
  and(eq(catalogueRegion.version, version), eq(catalogueRegion.key, key));
const regionHints = (version: number, key: string) =>
  and(eq(catalogueRegionalHint.version, version), eq(catalogueRegionalHint.region, key));

/** The draft store over one transaction on the app's pool; the platform audit write joins it. */
export function draftStore(tx: Tx, audit: Pick<AuditContract, 'recordPlatform'>): DraftStore {
  return {
    async read() {
      const published = await readCatalogueVersion(tx, eq(catalogueVersion.status, 'published'));
      if (!published) throw new Error('no published catalogue version');
      return { published, draft: await readCatalogueVersion(tx, isDraft) };
    },

    async lockDraft() {
      const [row] = await tx
        .select({
          version: catalogueVersion.version,
          revision: catalogueVersion.revision,
          revisedBy: catalogueVersion.revisedBy,
        })
        .from(catalogueVersion)
        .where(isDraft)
        .for('update');
      return row ?? null;
    },

    async createDraft(from, to, operatorId, createdAt) {
      await tx.insert(catalogueVersion).values({ version: to, status: 'draft', createdBy: operatorId, createdAt });
      for (const table of COPIED) {
        const name = sql`${sql.identifier('jobs')}.${sql.identifier(getTableName(table))}`;
        const columns = sql.join(
          Object.values(getTableColumns(table))
            .filter((column) => column.name !== 'version')
            .map((column) => sql.identifier(column.name)),
          sql`, `,
        );
        await tx.execute(
          sql`insert into ${name} (version, ${columns}) select ${to}, ${columns} from ${name} where version = ${from}`,
        );
      }
    },

    async touch(version, operatorId, at) {
      await tx
        .update(catalogueVersion)
        .set({ revision: sql`${catalogueVersion.revision} + 1`, revisedBy: operatorId, revisedAt: at })
        .where(and(eq(catalogueVersion.version, version), isDraft));
    },

    async putPack(version, previousKey, { key, label }) {
      if (previousKey === null) {
        await tx.insert(cataloguePack).values({
          version,
          key,
          label: { en: label },
          position: sql`(select coalesce(max(position), -1) + 1 from jobs.catalogue_pack where version = ${version})`,
        });
        return;
      }
      if (previousKey === key) {
        await tx
          .update(cataloguePack)
          .set({ label: setEnglish(cataloguePack.label, label) })
          .where(pack(version, key));
        return;
      }
      // A new pack's key changes: the row under the new key first, its entries moved to it, then the old row goes.
      await tx.execute(sql`insert into jobs.catalogue_pack (version, key, position, label, state)
        select version, ${key}, position, jsonb_set(label, '{en}', to_jsonb(${label}::text)), state
        from jobs.catalogue_pack where version = ${version} and key = ${previousKey}`);
      for (const table of children)
        await tx
          .update(table)
          .set({ packKey: key })
          .where(and(eq(table.version, version), eq(table.packKey, previousKey)));
      await tx.delete(cataloguePack).where(pack(version, previousKey));
    },

    async putRegion(version, previousKey, { key, label }) {
      if (previousKey === null) {
        await tx.insert(catalogueRegion).values({
          version,
          key,
          label: { en: label },
          position: sql`(select coalesce(max(position), -1) + 1 from jobs.catalogue_region where version = ${version})`,
        });
        return;
      }
      if (previousKey === key) {
        await tx
          .update(catalogueRegion)
          .set({ label: setEnglish(catalogueRegion.label, label) })
          .where(regionRow(version, key));
        return;
      }
      // A new region's key changes: the row under the new key first, its hints moved to it, then the old row goes.
      await tx.execute(sql`insert into jobs.catalogue_region (version, key, position, label, state)
        select version, ${key}, position, jsonb_set(label, '{en}', to_jsonb(${label}::text)), state
        from jobs.catalogue_region where version = ${version} and key = ${previousKey}`);
      await tx.update(catalogueRegionalHint).set({ region: key }).where(regionHints(version, previousKey));
      await tx.delete(catalogueRegion).where(regionRow(version, previousKey));
    },

    async putFamily(version, adding, { key, label }) {
      if (adding)
        await tx.insert(catalogueFamily).values({
          version,
          key,
          label: { en: label },
          position: sql`(select coalesce(max(position), -1) + 1 from jobs.catalogue_family where version = ${version})`,
        });
      else
        await tx
          .update(catalogueFamily)
          .set({ label: setEnglish(catalogueFamily.label, label) })
          .where(familyRow(version, key));
    },

    async setRoleFamily(version, jobTypeKey, family) {
      await tx.update(catalogueJobType).set({ family }).where(jobType(version, jobTypeKey));
    },

    async putSkill(version, { adding, key, name, category, description, levels, aliases, links }) {
      const values = {
        name,
        category,
        description,
        level1: levels[1],
        level2: levels[2],
        level3: levels[3],
        level4: levels[4],
        level5: levels[5],
      };
      if (adding)
        await tx.insert(catalogueSkill).values({
          ...values,
          version,
          key,
          position: sql`(select coalesce(max(position), -1) + 1 from jobs.catalogue_skill where version = ${version})`,
        });
      else await tx.update(catalogueSkill).set(values).where(skillRow(version, key));
      // Aliases and links are the skill's own rows: replaced whole, so the saved form is what is stored.
      await tx
        .delete(catalogueSkillAlias)
        .where(and(eq(catalogueSkillAlias.version, version), eq(catalogueSkillAlias.skillKey, key)));
      await tx
        .delete(catalogueSkillLink)
        .where(and(eq(catalogueSkillLink.version, version), eq(catalogueSkillLink.skillKey, key)));
      if (aliases.length)
        await tx
          .insert(catalogueSkillAlias)
          .values(aliases.map((a) => ({ version, skillKey: key, normalised: normaliseAlias(a.alias), ...a })));
      if (links.length)
        await tx.insert(catalogueSkillLink).values(
          links.map((l) => ({
            version,
            skillKey: key,
            packKey: l.packKey ?? '',
            competencyKey: nameKey(l.competency),
            competency: l.competency,
            importance: l.importance,
            role: l.role,
          })),
        );
    },

    async pendingProposal(id) {
      const [row] = await tx
        .select({ name: skillProposal.name })
        .from(skillProposal)
        .where(and(eq(skillProposal.id, id), eq(skillProposal.status, 'pending')))
        .for('update');
      return row?.name ?? null;
    },

    async decideProposal(id, decision) {
      const [row] = await tx
        .update(skillProposal)
        .set({
          status: decision.status,
          decidedBy: decision.operatorId,
          decidedAt: decision.at,
          decidedReason: decision.reason,
          decidedSkill: decision.skillKey,
          excerpt: null,
        })
        .where(and(eq(skillProposal.id, id), eq(skillProposal.status, 'pending')))
        .returning({ id: skillProposal.id });
      return row !== undefined;
    },

    async putCompetency(version, { packKey, position, levels, skills, previousName, ...fields }) {
      const values = {
        ...fields,
        level1: levels[1],
        level2: levels[2],
        level3: levels[3],
        level4: levels[4],
        level5: levels[5],
      };
      // Skill links name a kit competency by its pack and name, so a rename carries them along (AIV-P1-686).
      const name = fields.name;
      const links = (of: string) =>
        and(
          eq(catalogueSkillLink.version, version),
          eq(catalogueSkillLink.packKey, packKey),
          eq(catalogueSkillLink.competencyKey, nameKey(of)),
        );
      const relink = async () => {
        if (previousName !== null && previousName !== name)
          await tx
            .update(catalogueSkillLink)
            .set({ competency: name, competencyKey: nameKey(name) })
            .where(links(previousName));
        if (!skills) return;
        await tx.delete(catalogueSkillLink).where(links(name));
        if (skills.length)
          await tx.insert(catalogueSkillLink).values(
            skills.map((l) => ({
              version,
              skillKey: l.skill,
              packKey,
              competencyKey: nameKey(name),
              competency: name,
              importance: l.importance,
              role: l.role,
            })),
          );
      };
      if (position !== null) {
        await tx
          .update(cataloguePackCompetency)
          .set(values)
          .where(competency(version, packKey, position));
        await relink();
        return position;
      }
      const [row] = await tx
        .insert(cataloguePackCompetency)
        .values({
          ...values,
          version,
          packKey,
          type: 'desirable',
          position: sql`(select coalesce(max(position), -1) + 1 from jobs.catalogue_pack_competency
            where version = ${version} and pack_key = ${packKey})`,
        })
        .returning({ position: cataloguePackCompetency.position });
      if (!row) throw new Error('competency not inserted');
      await relink();
      return row.position;
    },

    async jobTypeKeyUsed(key) {
      const [row] = await tx
        .select({ key: catalogueJobType.key })
        .from(catalogueJobType)
        .where(eq(catalogueJobType.key, key))
        .limit(1);
      return row !== undefined;
    },

    async putJobType(version, { adding, key, label, evidence, starters, codeAnchors, competencies }, order) {
      if (adding)
        await tx.insert(catalogueJobType).values({
          version,
          key,
          // Set by the reorder below.
          position: 0,
          label: { en: label },
          evidence: { en: evidence },
          starterCompetencies: [...starters],
          codeAnchors,
        });
      else
        await tx
          .update(catalogueJobType)
          .set({
            label: setEnglish(catalogueJobType.label, label),
            evidence: setEnglish(catalogueJobType.evidence, evidence),
            starterCompetencies: [...starters],
            codeAnchors,
          })
          .where(jobType(version, key));
      // The defaults are the job type's own rows: replaced whole, so the saved form is what is stored.
      await tx
        .delete(catalogueJobTypeCompetency)
        .where(and(eq(catalogueJobTypeCompetency.version, version), eq(catalogueJobTypeCompetency.jobTypeKey, key)));
      await tx.insert(catalogueJobTypeCompetency).values(
        competencies.map((d, position) => ({
          version,
          jobTypeKey: key,
          competencyKey: d.competency,
          position,
          weightPercent: d.weightPercent,
          levelNeeded: d.levelNeeded,
          type: d.type,
        })),
      );
      const keys = sql.join(
        order.map((k) => sql`${k}`),
        sql`, `,
      );
      await tx
        .update(catalogueJobType)
        .set({ position: sql`array_position(array[${keys}]::text[], ${catalogueJobType.key}) - 1` })
        .where(eq(catalogueJobType.version, version));
    },

    async putPlatformCompetency(version, { adding, key, previousName, levels, skills, ...fields }) {
      const values = {
        ...fields,
        level1: levels[1],
        level2: levels[2],
        level3: levels[3],
        level4: levels[4],
        level5: levels[5],
      };
      const row = and(eq(catalogueCompetency.version, version), eq(catalogueCompetency.key, key));
      if (adding)
        await tx.insert(catalogueCompetency).values({
          ...values,
          version,
          key,
          position: sql`(select coalesce(max(position), -1) + 1 from jobs.catalogue_competency where version = ${version})`,
        });
      else await tx.update(catalogueCompetency).set(values).where(row);
      // Job types and skill links name a platform competency (a link with no pack), so a rename carries them along.
      const name = fields.name;
      if (previousName !== null && previousName !== name) {
        await tx.execute(sql`update jobs.catalogue_job_type
          set starter_competencies = array_replace(starter_competencies, ${previousName}, ${name}),
            code_anchors = case when code_anchors ? ${previousName}
              then (code_anchors - ${previousName}) || jsonb_build_object(${name}::text, code_anchors -> ${previousName})
              else code_anchors end
          where version = ${version} and ${previousName} = any(starter_competencies)`);
        await tx
          .update(catalogueSkillLink)
          .set({ competency: name, competencyKey: nameKey(name) })
          .where(
            and(
              eq(catalogueSkillLink.version, version),
              eq(catalogueSkillLink.packKey, ''),
              eq(catalogueSkillLink.competencyKey, nameKey(previousName)),
            ),
          );
      }
      // The links named here replace the competency's links: the saved form is what is stored.
      const linked = and(
        eq(catalogueSkillLink.version, version),
        eq(catalogueSkillLink.packKey, ''),
        eq(catalogueSkillLink.competencyKey, nameKey(name)),
      );
      await tx.delete(catalogueSkillLink).where(linked);
      if (skills.length)
        await tx.insert(catalogueSkillLink).values(
          skills.map((l) => ({
            version,
            skillKey: l.skill,
            packKey: '',
            competencyKey: nameKey(name),
            competency: name,
            importance: l.importance,
            role: l.role,
          })),
        );
    },

    async putHint(version, { packKey, region, position, levels, ...fields }) {
      const values = {
        ...fields,
        level1: levels[1],
        level2: levels[2],
        level3: levels[3],
        level4: levels[4],
        level5: levels[5],
      };
      if (position !== null) {
        await tx
          .update(catalogueRegionalHint)
          .set(values)
          .where(hint(version, packKey, region, position));
        return position;
      }
      const [row] = await tx
        .insert(catalogueRegionalHint)
        .values({
          ...values,
          version,
          packKey,
          region,
          type: 'desirable',
          position: sql`(select coalesce(max(position), -1) + 1 from jobs.catalogue_regional_hint
            where version = ${version} and pack_key = ${packKey} and region = ${region})`,
        })
        .returning({ position: catalogueRegionalHint.position });
      if (!row) throw new Error('hint not inserted');
      return row.position;
    },

    async setState(version, entry, state) {
      const set = { state };
      if (entry.entry === 'skill') {
        await tx.update(catalogueSkill).set({ state }).where(skillRow(version, entry.skill));
      } else if (entry.entry === 'platformCompetency') {
        await tx
          .update(catalogueCompetency)
          .set({ state })
          .where(and(eq(catalogueCompetency.version, version), eq(catalogueCompetency.key, entry.competency)));
      } else if (entry.entry === 'family') {
        await tx.update(catalogueFamily).set({ state }).where(familyRow(version, entry.family));
      } else if (entry.entry === 'regionalHint') {
        await tx
          .update(catalogueRegionalHint)
          .set(set)
          .where(hint(version, entry.packKey, entry.region, entry.position));
      } else if (entry.entry === 'jobType') {
        await tx.update(catalogueJobType).set(set).where(jobType(version, entry.jobTypeKey));
      } else if (entry.entry === 'region') {
        // Its hints are not touched: they read back as archived through their region (ADR-013 point 16).
        await tx.update(catalogueRegion).set(set).where(regionRow(version, entry.region));
      } else if (entry.entry === 'pack') {
        await tx.update(cataloguePack).set(set).where(pack(version, entry.packKey));
      } else {
        await tx
          .update(cataloguePackCompetency)
          .set(set)
          .where(competency(version, entry.packKey, entry.position));
      }
    },

    async remove(version, entry) {
      if (entry.entry === 'skill') {
        // Not reached from the editor, which only moves a skill's state; kept so the entry kinds stay complete.
        for (const table of [catalogueSkillLink, catalogueSkillAlias])
          await tx.delete(table).where(and(eq(table.version, version), eq(table.skillKey, entry.skill)));
        await tx.delete(catalogueSkill).where(skillRow(version, entry.skill));
        return;
      }
      // A platform competency is never removed: it leaves by a state change, and job type defaults reference it.
      if (entry.entry === 'platformCompetency') throw new Error('a platform competency is archived, never removed');
      if (entry.entry === 'family') {
        await tx.delete(catalogueFamily).where(familyRow(version, entry.family));
        return;
      }
      if (entry.entry === 'jobType') {
        await tx
          .delete(catalogueJobTypeCompetency)
          .where(
            and(
              eq(catalogueJobTypeCompetency.version, version),
              eq(catalogueJobTypeCompetency.jobTypeKey, entry.jobTypeKey),
            ),
          );
        await tx.delete(catalogueJobType).where(jobType(version, entry.jobTypeKey));
        return;
      }
      if (entry.entry === 'region') {
        await tx.delete(catalogueRegionalHint).where(regionHints(version, entry.region));
        await tx.delete(catalogueRegion).where(regionRow(version, entry.region));
        return;
      }
      const { packKey } = entry;
      if (entry.entry === 'regionalHint') {
        await tx.delete(catalogueRegionalHint).where(hint(version, packKey, entry.region, entry.position));
        return;
      }
      if (entry.entry === 'competency') {
        await tx.delete(cataloguePackCompetency).where(competency(version, packKey, entry.position));
        return;
      }
      for (const table of children)
        await tx.delete(table).where(and(eq(table.version, version), eq(table.packKey, packKey)));
      await tx.delete(cataloguePack).where(pack(version, packKey));
    },

    recordPlatform: (entry) => audit.recordPlatform(entry, tx),
  };
}
