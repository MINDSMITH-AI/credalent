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
import { README_LIMIT, groupOrigins, LEVEL_CAP, quotesComment, type EvidenceItemView } from '@credalent/evidence';
import type { Tx } from '@credalent/db';
import {
  disputedSkills,
  resolveSkill,
  scoreSkills,
  skillId,
  type SkillFinding,
  type SkillScore,
} from '../domain/skills.ts';
import type { FirstPassRubric } from './firstPass.ts';
import type { StoredAssessment } from './assessment.ts';
import type { WorkerPorts } from './worker.ts';

// shortcut: `evidence.mapToSkill` returns no claim label, so a docstring and a comment after code on its line, which
// `commentLines` leaves to the model's label, still count as submitted work here; add the label to the task when its
// prompt next changes. The opposite too: what `commentLines`' own `shortcut:` lists as code read for prose (a `# ` or
// `-- ` line in a multi-line string, code after `/* a */` on its line, all after a `/*` a string never closes, live code
// with a commented-out copy above it) is a claim here. Read comments per language if pilot repositories show either.
const isComment = (i: EvidenceItemView, start: number, end: number) =>
  !!i.skillCode && quotesComment(i.excerptSpan ?? '', i.excerpt, start, end);

/** The skill score; `commentDropped` when it is the stored one with its quoted code comments made claims (AIV-P1-797). */
export async function assessSkills(
  ports: WorkerPorts,
  tx: Tx,
  workspaceId: string,
  jobId: string,
  candidateId: string,
  rubric: FirstPassRubric,
  evidence: readonly EvidenceItemView[],
  last: StoredAssessment | null,
): Promise<{ score: SkillScore | null; commentDropped: boolean }> {
  const skills = rubric.skills;
  if (!skills?.length) return { score: null, commentDropped: false };
  const disputed = new Set(
    evidence.filter((i) => i.openContradiction || i.provenance === 'contradictory').map((i) => i.sourceId),
  );
  const marked = disputedSkills(evidence, disputed, skills);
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
        // Only when there is one, so no stored fingerprint changes without a disputed source.
        ...(marked.contradicted.size || marked.setAside.size
          ? [[...marked.contradicted].toSorted(), [...marked.setAside].toSorted()]
          : []),
      ]),
    )
    .digest('hex');
  const origins = groupOrigins([...new Map(items.map((i) => [i.sourceId, i.source])).values()]);
  const findingOf = (
    i: EvidenceItemView,
    id: string,
    f: Pick<SkillFinding, 'level' | 'confidence' | 'start' | 'end' | 'strength' | 'provenance'>,
  ): SkillFinding => ({
    ...f,
    itemId: i.id,
    competencyId: id,
    origin: origins.findIndex((group) => group.includes(i.sourceId)),
    quoteKey: normaliseAlias(i.excerpt.slice(f.start, f.end)),
    ...(i.skillCode && { commit: i.skillCode.commit, independent: i.skillCode.independent }),
    ...(i.source.kind === 'document' && { document: true }),
    ...(i.source.kind === 'cv' && { cvLine: i.excerpt.trim() }),
  });
  if (last?.policyVersion === 3 && last.skillScore?.fingerprint === fingerprint) {
    const { rows } = last.skillScore;
    const byId = new Map(items.map((i) => [i.id, i]));
    let commentDropped = false;
    // SAFETY: a comment counted before AIV-P1-797 is taken out from the stored citations, never by asking the model
    // again: a new answer could move a skill that rests on code, and the audit note would blame the comment.
    const replayed = rows.flatMap((r) => {
      const cited = r.citations.map((c) => {
        const i = byId.get(c.itemId);
        if (!i) throw new Error('Invalid skill citation');
        return { c, i, comment: c.provenance !== 'claim' && isComment(i, c.start, c.end) };
      });
      commentDropped ||= cited.some((x) => x.comment);
      return cited.map(({ c: { level, confidence, start, end, strength, provenance }, i, comment }) => {
        const f = findingOf(i, r.id, { level, confidence, start, end, strength, provenance });
        if (comment) return { ...f, provenance: 'claim' as const, strength: 'claim' as const };
        // Only an independent repository's comment, rated as high as this finding, can have corroborated it; one stored at
        // 4 may have been a 5.
        const vouched = cited.some((x) => x.comment && x.i.skillCode?.independent && x.c.level >= Math.min(level, 4));
        // shortcut: a Strong finding nothing corroborated was stored at level 4 whatever the model gave. So a level 5
        // corroborated beside such a comment stored at 4 or 5 falls to 4 when the other independent code was a 5 stored at
        // 4, which can lower the backed score and the confidence. Not rare: one model link gives its level to all it
        // cites, code and comment alike. It falls because nothing may stay corroborated by a comment alone (AGENTS.md
        // 1.6). Likewise a comment rated 5 there widens "up to N" to 4, not 5. Store the model's own level if pilot
        // reviews show either.
        return vouched && provenance === 'corroborated'
          ? { ...f, provenance: 'submitted' as const }
          : { ...f, settled: true };
      });
    });
    if (!commentDropped) return { score: last.skillScore, commentDropped };
    const stillUnresolved = new Set(rows.filter((r) => r.unresolved).map((r) => r.id));
    return { score: scoreSkills(rubric.id, skills, replayed, fingerprint, stillUnresolved, marked), commentDropped };
  }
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
    // SAFETY: a comment in a code file is the candidate's own prose: a claim, as in competency mapping (AGENTS.md 1.6).
    const claim =
      cv ||
      isComment(i, start, end) ||
      !!resolveSkill(quote, skills) ||
      (!code && (i.source.kind !== 'document' || i.provenance !== 'corroborated' || i.strength === 'claim'));
    const strength = claim ? 'claim' : (code?.strength ?? (i.strength === 'strong' ? 'medium' : i.strength));
    // A claim widens "up to N" by no more than its file could back, as in competency mapping.
    const cap = LEVEL_CAP[code?.strength ?? (claim ? 'strong' : strength)];
    const key = JSON.stringify([id, i.id, start, end]);
    if (seen.has(key)) return;
    seen.add(key);
    const provenance = claim ? 'claim' : 'submitted';
    findings.push(findingOf(i, id, { level: Math.min(level, cap), confidence, start, end, strength, provenance }));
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
  return {
    score: scoreSkills(rubric.id, skills, findings, fingerprint, unresolved, marked),
    commentDropped: false,
  };
}
