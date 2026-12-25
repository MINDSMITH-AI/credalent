import { normaliseAlias } from '@credalent/jobs';
import { createHash } from 'node:crypto';
import {
  detectUnusualContent,
  mapToSkillRequest,
  MAP_TO_SKILL_VERSION,
  MAX_CALL_SOURCE_CHARS,
  MAX_SOURCE_CHARS,
  type Source,
} from '@credalent/ai';
import { README_LIMIT, groupOrigins, LEVEL_CAP, type EvidenceItemView } from '@credalent/evidence';
import type { Tx } from '@credalent/db';
import { resolveSkill, scoreSkills, skillId, type SkillFinding } from '../domain/skills.ts';
import type { FirstPassRubric } from './firstPass.ts';
import type { WorkerPorts } from './worker.ts';

export async function assessSkills(
  ports: WorkerPorts,
  tx: Tx,
  workspaceId: string,
  jobId: string,
  candidateId: string,
  rubric: FirstPassRubric,
  evidence: readonly EvidenceItemView[],
) {
  const skills = rubric.skills;
  if (!skills?.length) return null;
  const disputed = new Set(
    evidence.filter((i) => i.openContradiction || i.provenance === 'contradictory').map((i) => i.sourceId),
  );
  // Skills a disputed source names (AIV-P1-564). shortcut: a disputed source that shows a skill without naming it is
  // not marked; carry its mapping if pilot reviewers miss a conflict.
  const contradicted = new Set<string>();
  for (const i of evidence.filter((e) => disputed.has(e.sourceId))) {
    const text = ` ${normaliseAlias(i.excerpt)} `;
    for (const s of skills)
      if ([s.name, ...s.aliases].some((n) => text.includes(` ${normaliseAlias(n)} `))) contradicted.add(skillId(s));
  }
  const items = evidence.filter(
    (i) =>
      i.workspaceId === workspaceId &&
      i.candidateId === candidateId &&
      !disputed.has(i.sourceId) &&
      (i.source.kind === 'repository'
        ? (i.limit === README_LIMIT && i.createdAt.getTime() === i.source.checkedAt?.getTime()) ||
          i.skillCode?.competencyIds.some((id) => rubric.competencies.some((c) => c.id === id))
        : i.source.kind === 'cv' ||
          i.competencies.some((c) => c.jobId === jobId && rubric.competencies.some((r) => r.id === c.competencyId))) &&
      !detectUnusualContent(i.excerpt).length,
  );
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify([
        MAP_TO_SKILL_VERSION,
        'unresolved', // bump when a stored row's shape changes, so a re-assessment recomputes it (AIV-P1-562)
        Boolean(ports.ai),
        rubric.id,
        items.map((i) => [i.id, i.strength, i.provenance, i.skillCode, i.competencies]),
        // Only when there is one, so no stored fingerprint changes without a contradiction.
        ...(contradicted.size ? [[...contradicted].toSorted()] : []),
      ]),
    )
    .digest('hex');
  const last = await ports.storeFor(tx).latest(workspaceId, candidateId, jobId);
  if (last?.policyVersion === 3 && last.skillScore?.fingerprint === fingerprint) return last.skillScore;
  const origins = groupOrigins([...new Map(items.map((i) => [i.sourceId, i.source])).values()]);
  const findings: SkillFinding[] = [];
  const seen = new Set<string>();
  const unresolved = new Set<string>();
  /** True when the text is a term two skills share; each of them reads unresolved and gets no credit from it. */
  const ambiguous = (text: string) => {
    const hits = skills.filter((s) => s.ambiguous.some((a) => normaliseAlias(a) === normaliseAlias(text)));
    for (const s of hits) unresolved.add(skillId(s));
    return hits.length > 0;
  };
  const add = (i: EvidenceItemView, id: string, level: number, confidence: number, start: number, end: number) => {
    const skill = skills.find((s) => skillId(s) === id);
    if (!skill) throw new Error('Invalid skill mapping');
    const cv = i.source.kind === 'cv';
    const related = i.competencies.filter(
      (c) =>
        c.jobId === jobId &&
        rubric.competencies.some((r) => r.id === c.competencyId && skill.competencies.includes(r.name)),
    );
    const code = i.skillCode;
    if (
      code &&
      !rubric.competencies.some((r) => code.competencyIds.includes(r.id) && skill.competencies.includes(r.name))
    )
      return;
    if (!cv && !code && i.limit !== README_LIMIT && !related.length) return;
    const quote = i.excerpt.slice(start, end);
    // A confirmed competency does not independently confirm every skill mentioned beside it.
    const claim =
      cv ||
      !!resolveSkill(quote, skills) ||
      (!code && (i.source.kind !== 'document' || i.provenance !== 'corroborated' || i.strength === 'claim'));
    const strength = claim ? 'claim' : (code?.strength ?? (i.strength === 'strong' ? 'medium' : i.strength));
    const cap = claim ? 5 : LEVEL_CAP[strength];
    const key = JSON.stringify([id, i.id, start, end]);
    if (seen.has(key)) return;
    seen.add(key);
    findings.push({
      itemId: i.id,
      competencyId: id,
      level: Math.min(level, cap),
      confidence,
      start,
      end,
      origin: origins.findIndex((group) => group.includes(i.sourceId)),
      quoteKey: normaliseAlias(quote),
      ...(code && { commit: code.commit, independent: code.independent }),
      ...(i.source.kind === 'document' && { document: true }),
      provenance: claim ? 'claim' : 'submitted',
      strength,
      ...(cv && { cvLine: i.excerpt.trim() }),
    });
  };
  const batches: Source[][] = [];
  let size = 0;
  for (const i of items) {
    const exact = resolveSkill(i.excerpt, skills);
    if (ambiguous(i.excerpt)) continue;
    if (i.source.kind === 'cv' && exact) {
      add(i, exact, 1, 1, 0, i.excerpt.length);
      continue;
    }
    if (!ports.ai || !i.excerpt.trim() || i.excerpt.length > MAX_SOURCE_CHARS) continue;
    if (!batches.length || size + i.excerpt.length > MAX_CALL_SOURCE_CHARS) {
      batches.push([]);
      size = 0;
    }
    batches.at(-1)?.push({
      id: i.id,
      kind:
        i.source.kind === 'cv'
          ? 'cv'
          : i.source.kind === 'repository'
            ? 'repo'
            : i.source.kind === 'reference_call'
              ? 'reference'
              : i.source.kind === 'interview_note'
                ? 'interview'
                : 'document',
      text: i.excerpt,
    });
    size += i.excerpt.length;
  }
  if (ports.ai && batches.length) {
    const identifiers = await ports.identifiersOf(tx, workspaceId, candidateId);
    for (const sources of batches) {
      const { links } = await ports.ai.generateStructured({
        ...mapToSkillRequest(
          skills.map((s) => ({ ...s, id: skillId(s) })),
          sources,
        ),
        workspaceId,
        jobId,
        identifiers: identifiers ?? undefined,
      });
      for (const l of links)
        for (const c of l.citations) {
          const i = items.find((item) => item.id === c.sourceId);
          if (!i || !sources.some((s) => s.id === c.sourceId)) throw new Error('Invalid skill citation');
          const named = resolveSkill(c.quote, skills);
          if ((named && named !== l.skillId) || ambiguous(c.quote)) continue;
          add(i, l.skillId, named ? 1 : l.level, l.confidence, c.start, c.end);
        }
    }
  }
  return scoreSkills(rubric.id, skills, findings, fingerprint, unresolved, contradicted);
}
