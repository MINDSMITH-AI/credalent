import { normaliseAlias, type ApprovedSkill } from '@credalent/jobs';
import { assess, counts, type EvidenceLink } from './assess.ts';

export type SkillFinding = EvidenceLink & {
  confidence: number;
  start: number;
  end: number;
  commit?: string;
  origin?: number;
  independent?: boolean;
  document?: boolean;
  quoteKey?: string;
  /** Read back from a stored score, its corroboration already decided: kept as it is (AIV-P1-797). */
  settled?: boolean;
};
export const skillId = (s: ApprovedSkill) => s.source + ':' + s.skillKey;

export function resolveSkill(text: string, skills: readonly ApprovedSkill[]) {
  const key = normaliseAlias(text);
  const hits = skills.filter((s) => [s.name, ...s.aliases].some((n) => normaliseAlias(n) === key));
  const [hit] = hits;
  return hit && hits.length === 1 && !hit.ambiguous.some((n) => normaliseAlias(n) === key) ? skillId(hit) : null;
}

const terms = (s: ApprovedSkill) => [s.name, ...s.aliases];

/**
 * What a disputed source does to the skills its lines name (AIV-P1-564). `contradicted`: named by a line that is itself
 * in an open contradiction. `setAside`: named by another line of a source left out of the score (`disputed`), so it is
 * never "Not mentioned". A line a person resolved is set aside, never contradicted.
 */
// shortcut: a disputed line that shows a skill without naming it is not marked; carry its mapping if reviewers miss one.
export function disputedSkills(
  items: readonly { sourceId: string; excerpt: string; openContradiction?: unknown }[],
  disputed: ReadonlySet<string>,
  skills: readonly ApprovedSkill[],
) {
  const named = (lines: typeof items, termsOf: (s: ApprovedSkill) => readonly string[]) => {
    const texts = lines.map((i) => ` ${normaliseAlias(i.excerpt)} `);
    return new Set(
      skills
        .filter((s) => termsOf(s).some((n) => texts.some((t) => t.includes(` ${normaliseAlias(n)} `))))
        .map(skillId),
    );
  };
  // A term two skills share names neither (`resolveSkill`), so it never contradicts one; its rows are still set aside.
  const own = (s: ApprovedSkill) => {
    const shared = new Set(s.ambiguous.map(normaliseAlias));
    return terms(s).filter((n) => !shared.has(normaliseAlias(n)));
  };
  const contradicted = named(
    items.filter((i) => i.openContradiction),
    own,
  );
  const leftOut = named(
    items.filter((i) => disputed.has(i.sourceId)),
    terms,
  );
  return { contradicted, setAside: new Set([...leftOut].filter((id) => !contradicted.has(id))) };
}

// Fundamental links carry full importance, supporting links half. One skill keeps its strongest link.
export function weight(s: ApprovedSkill) {
  return (
    s.weightPercent ??
    (s.links.length ? Math.max(...s.links.map((l) => l.importance * (l.role === 'supporting' ? 0.5 : 1))) : 1)
  );
}

export function scoreSkills(
  versionId: string,
  skills: readonly ApprovedSkill[],
  findings: readonly SkillFinding[],
  fingerprint: string,
  // Skills some source named by a term that could mean another skill too. A row reads unresolved only when nothing
  // else names that skill: a real claim or work on it is shown as that (AIV-P1-562).
  unresolved: ReadonlySet<string> = new Set(),
  // `disputedSkills` (AIV-P1-564): what the sources left out of the score named, so their rows say so.
  { contradicted, setAside }: { contradicted?: ReadonlySet<string>; setAside?: ReadonlySet<string> } = {},
) {
  if (!skills.length) return null;
  const total = skills.reduce((sum, s) => sum + weight(s), 0);
  const competencies = skills.map((s) => ({
    id: skillId(s),
    weightPercent: (100 * weight(s)) / total,
    levelNeeded: s.levelNeeded,
    type: s.type,
  }));
  // A second origin must show the same skill and level. Repeated claims never vouch for each other.
  const settled = findings.map((f): SkillFinding => {
    if (f.settled || f.provenance !== 'submitted') return f;
    const confirmed = findings.some(
      (g) =>
        g.competencyId === f.competencyId &&
        g.independent &&
        g.provenance !== 'claim' &&
        g.strength !== 'supporting' &&
        g.level >= f.level &&
        g.origin !== f.origin &&
        g.commit !== f.commit &&
        g.quoteKey !== f.quoteKey,
    );
    if (confirmed) return { ...f, provenance: 'corroborated' };
    if (f.document) return { ...f, provenance: 'claim', strength: 'claim' };
    return f.strength === 'strong' ? { ...f, strength: 'medium', level: Math.min(f.level, 4) } : f;
  });
  // One contribution per origin or repeated quotation per skill. Retain all source pointers for review.
  const unique: SkillFinding[] = [];
  for (const f of settled.toSorted(
    (a, b) => Number(counts(b)) - Number(counts(a)) || b.level - a.level || a.itemId.localeCompare(b.itemId),
  )) {
    if (
      !unique.some(
        (u) =>
          u.competencyId === f.competencyId &&
          (u.itemId === f.itemId ||
            (u.origin !== undefined && u.origin === f.origin) ||
            (u.quoteKey && u.quoteKey === f.quoteKey)),
      )
    )
      unique.push(f);
  }
  const result = assess({ versionId, competencies }, unique);
  const rows = skills.map((s, i) => {
    const c = result.competencies[i];
    if (!c) throw new Error('Missing skill assessment');
    const own = settled.filter((f) => f.competencyId === c.competencyId);
    const level = c.proven.level || null;
    const status = level === null ? 'unverified' : level >= c.levelNeeded ? 'met' : 'below';
    return {
      id: c.competencyId,
      name: s.name,
      weightPercent: c.weightPercent,
      required: c.levelNeeded,
      mandatory: c.mandatory,
      requiredText: s.levels[c.levelNeeded - 1] ?? null,
      level,
      levelText: level ? (s.levels[level - 1] ?? null) : null,
      status,
      evidenceCount: unique.filter((f) => f.competencyId === c.competencyId).length,
      claimed: c.claimedLevel || null,
      ...(unresolved.has(c.competencyId) && !own.length && { unresolved: true as const }),
      ...(contradicted?.has(c.competencyId) && { contradicted: true as const }),
      ...(setAside?.has(c.competencyId) && !own.length && { setAside: true as const }),
      citations: own.map(({ itemId, start, end, commit, confidence, level: shown, strength, provenance }) => ({
        itemId,
        start,
        end,
        ...(commit && { commit }),
        confidence,
        level: shown,
        strength,
        provenance,
        backed: counts({ strength, provenance }),
      })),
    };
  });
  const covered = rows.filter((r) => r.level !== null).length;
  return {
    fingerprint,
    rows,
    covered,
    confidence: covered ? result.confidence : null,
    backedScore: findings.length ? result.backedScore : null,
    upperBound: findings.length ? result.upperBound : null,
  };
}
export type SkillScore = NonNullable<ReturnType<typeof scoreSkills>>;
