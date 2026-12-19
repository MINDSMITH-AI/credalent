import type { Tx } from '@credalent/db/client';
import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import type { CatalogueVersion } from '../domain/catalogue.ts';
import type { CatalogueDraft } from '../domain/catalogue-draft.ts';
import {
  catalogueFamily,
  catalogueJobType,
  cataloguePack,
  cataloguePackCompetency,
  catalogueRegion,
  catalogueRegionalHint,
  catalogueSkill,
  catalogueSkillAlias,
  catalogueCompetency,
  catalogueJobTypeCompetency,
  catalogueSkillLink,
  catalogueVersion,
} from './schema.ts';

type SkillRow = typeof catalogueRegionalHint.$inferSelect | typeof cataloguePackCompetency.$inferSelect;
const skill = ({
  name,
  meaning,
  evidence,
  level1,
  level2,
  level3,
  level4,
  level5,
  indicators,
  negativeIndicators,
  appliesTo,
  levelNeeded,
  type,
  state,
}: SkillRow) => ({
  name,
  meaning,
  evidence,
  // A version published before AIV-P1-557 has no 2 or 4: absent, never an empty string.
  levels: {
    1: level1,
    ...(level2 !== null && { 2: level2 }),
    3: level3,
    ...(level4 !== null && { 4: level4 }),
    5: level5,
  },
  indicators,
  negativeIndicators,
  appliesTo,
  levelNeeded,
  type,
  state,
});

/**
 * The newest version matching `where`, with every entry, retired ones flagged, in catalogue order, competencies with
 * their positions, and the version's revision; null when none.
 * `tx` is one repeatable-read snapshot (composition.ts): a draft may be saved or discarded meanwhile.
 */
export async function readCatalogueVersion(tx: Tx, where: SQL): Promise<CatalogueDraft | null> {
  const [header] = await tx
    .select()
    .from(catalogueVersion)
    .where(where)
    .orderBy(desc(catalogueVersion.version))
    .limit(1);
  if (!header) return null;
  const { version } = header;
  const families = await tx
    .select()
    .from(catalogueFamily)
    .where(eq(catalogueFamily.version, version))
    .orderBy(catalogueFamily.position);
  const jobTypes = await tx
    .select()
    .from(catalogueJobType)
    .where(eq(catalogueJobType.version, version))
    .orderBy(catalogueJobType.position);
  const regions = await tx
    .select()
    .from(catalogueRegion)
    .where(eq(catalogueRegion.version, version))
    .orderBy(catalogueRegion.position);
  const packs = await tx
    .select()
    .from(cataloguePack)
    .where(eq(cataloguePack.version, version))
    .orderBy(cataloguePack.position);
  const competencies = await tx
    .select()
    .from(cataloguePackCompetency)
    .where(eq(cataloguePackCompetency.version, version))
    .orderBy(cataloguePackCompetency.position);
  const hints = await tx
    .select({ hint: catalogueRegionalHint })
    .from(catalogueRegionalHint)
    .innerJoin(
      catalogueRegion,
      and(eq(catalogueRegion.version, version), eq(catalogueRegion.key, catalogueRegionalHint.region)),
    )
    .where(eq(catalogueRegionalHint.version, version))
    .orderBy(catalogueRegion.position, catalogueRegionalHint.position);
  const skills = await tx
    .select()
    .from(catalogueSkill)
    .where(eq(catalogueSkill.version, version))
    .orderBy(catalogueSkill.position);
  const platformCompetencies = await tx
    .select()
    .from(catalogueCompetency)
    .where(eq(catalogueCompetency.version, version))
    .orderBy(catalogueCompetency.position);
  const defaults = await tx
    .select()
    .from(catalogueJobTypeCompetency)
    .where(eq(catalogueJobTypeCompetency.version, version))
    .orderBy(catalogueJobTypeCompetency.position);
  const aliases = await tx.select().from(catalogueSkillAlias).where(eq(catalogueSkillAlias.version, version));
  const links = await tx.select().from(catalogueSkillLink).where(eq(catalogueSkillLink.version, version));
  return {
    version,
    status: header.status,
    publishedAt: header.publishedAt,
    publishedBy: header.publishedBy,
    reason: header.reason,
    revision: header.revision,
    revisedBy: header.revisedBy,
    revisedAt: header.revisedAt ?? header.createdAt,
    families: families.map(({ key, label, state }) => ({ key, label, state })),
    jobTypes: jobTypes.map(({ key, label, evidence, starterCompetencies, codeAnchors, state, family }) => ({
      key,
      label,
      evidence,
      starterCompetencies,
      defaults: defaults
        .filter((d) => d.jobTypeKey === key)
        .map(({ competencyKey, weightPercent, levelNeeded, type }) => ({
          competency: competencyKey,
          weightPercent,
          levelNeeded,
          type,
        })),
      codeAnchors,
      state,
      family,
    })),
    competencies: platformCompetencies.map((c) => ({
      key: c.key,
      name: c.name,
      meaning: c.meaning,
      evidence: c.evidence,
      levels: { 1: c.level1, 2: c.level2, 3: c.level3, 4: c.level4, 5: c.level5 },
      indicators: c.indicators,
      negativeIndicators: c.negativeIndicators,
      state: c.state,
    })),
    regions: regions.map(({ key, label, state }) => ({ key, label, state })),
    skills: skills.map((k) => ({
      key: k.key,
      name: k.name,
      category: k.category,
      description: k.description,
      levels: { 1: k.level1, 2: k.level2, 3: k.level3, 4: k.level4, 5: k.level5 },
      // Aliases and links read in a fixed order (by their text), so a version compares the same wherever it is read.
      aliases: aliases
        .filter((a) => a.skillKey === k.key)
        .toSorted((a, b) => (a.normalised < b.normalised ? -1 : 1))
        .map((a) => ({ alias: a.alias, context: a.context })),
      links: links
        .filter((l) => l.skillKey === k.key)
        .toSorted((a, b) => (`${a.packKey}:${a.competencyKey}` < `${b.packKey}:${b.competencyKey}` ? -1 : 1))
        .map((l) => ({
          packKey: l.packKey === '' ? null : l.packKey,
          competency: l.competency,
          importance: l.importance,
          role: l.role,
        })),
      state: k.state,
    })),
    packs: packs.map(({ key, label, state }) => ({
      key,
      label,
      state,
      competencies: competencies
        .filter((c) => c.packKey === key)
        .map((c) => ({ ...skill(c), core: c.core, position: c.position })),
      hints: hints
        .map((r) => r.hint)
        .filter((h) => h.packKey === key)
        .map((h) => ({ ...skill(h), region: h.region, position: h.position })),
    })),
  };
}

/**
 * The latest published version, or published version `version`; throws when there is none, since migration 0017 always
 * seeds version 1 and a rubric names only a version that was published.
 */
export async function readPublishedCatalogue(tx: Tx, version?: number): Promise<CatalogueVersion> {
  const isPublished = eq(catalogueVersion.status, 'published');
  const catalogue = await readCatalogueVersion(
    tx,
    version === undefined ? isPublished : sql`${isPublished} and ${eq(catalogueVersion.version, version)}`,
  );
  if (!catalogue) throw new Error('no published catalogue version');
  // Readers outside the editor get the entries only: no revision, no positions.
  const { revision: _revision, revisedBy: _revisedBy, revisedAt: _revisedAt, ...published } = catalogue;
  return {
    ...published,
    packs: published.packs.map((p) => ({
      ...p,
      competencies: p.competencies.map(({ position: _p, ...c }) => c),
      hints: p.hints.map(({ position: _p, ...h }) => h),
    })),
  };
}
