import { createHash } from 'node:crypto';
import {
  detectUnusualContent,
  mapToSkillRequest,
  MAP_TO_SKILL_VERSION,
  MAX_CALL_SOURCE_CHARS,
  MAX_SOURCE_CHARS,
  type Source,
} from '@credalent/ai';
import type { EvidenceItemView } from '@credalent/evidence';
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
  const items = evidence.filter(
    (i) =>
      i.workspaceId === workspaceId &&
      i.candidateId === candidateId &&
      !i.openContradiction &&
      i.provenance !== 'contradictory' &&
      (i.source.kind === 'cv' ||
        i.competencies.some((c) => c.jobId === jobId && rubric.competencies.some((r) => r.id === c.competencyId))) &&
      (i.source.kind !== 'repository' || i.codeCommit) &&
      !detectUnusualContent(i.excerpt).length,
  );
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify([
        MAP_TO_SKILL_VERSION,
        rubric.id,
        items.map((i) => [i.id, i.strength, i.provenance, i.codeCommit, i.competencies]),
      ]),
    )
    .digest('hex');
  const last = await ports.storeFor(tx).latest(workspaceId, candidateId, jobId);
  if (last?.policyVersion === 3 && last.skillScore?.fingerprint === fingerprint) return last.skillScore;
  const findings: SkillFinding[] = [];
  const seen = new Set<string>();
  const add = (i: EvidenceItemView, id: string, level: number, confidence: number, start: number, end: number) => {
    const skill = skills.find((s) => skillId(s) === id);
    if (!skill) throw new Error('Invalid skill mapping');
    const cv = i.source.kind === 'cv';
    const related = i.competencies.filter(
      (c) =>
        c.jobId === jobId &&
        rubric.competencies.some((r) => r.id === c.competencyId && skill.competencies.includes(r.name)),
    );
    if (!cv && !related.length) return;
    const key = JSON.stringify([id, i.id]);
    if (seen.has(key)) return;
    seen.add(key);
    const claim = cv || i.source.kind === 'reference_call';
    const cap = claim
      ? 5
      : Math.min(
          Math.max(...related.map((c) => c.level)),
          i.strength === 'strong' && i.provenance === 'corroborated'
            ? 5
            : i.strength === 'medium' || i.strength === 'strong'
              ? 4
              : 2,
        );
    findings.push({
      itemId: i.id,
      competencyId: id,
      level: Math.min(level, cap),
      confidence,
      start,
      end,
      ...(i.codeCommit && { commit: i.codeCommit }),
      provenance: claim ? 'claim' : i.provenance,
      strength: claim ? 'claim' : i.strength,
      ...(cv && { cvLine: i.excerpt.trim() }),
    });
  };
  const batches: Source[][] = [];
  let size = 0;
  for (const i of items) {
    const exact = resolveSkill(i.excerpt, skills);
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
      kind: i.source.kind === 'cv' ? 'cv' : i.source.kind === 'repository' ? 'repo' : 'document',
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
          if (
            (named && named !== l.skillId) ||
            skills.some((s) => s.ambiguous.some((a) => a.toLowerCase() === c.quote.trim().toLowerCase()))
          )
            continue;
          add(i, l.skillId, named ? 1 : l.level, l.confidence, c.start, c.end);
        }
    }
  }
  return scoreSkills(rubric.id, skills, findings, fingerprint);
}
