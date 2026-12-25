// AIV-P2-119, AIV-P1-564: who one preview drafts a request for, and what each is asked. Pure; type-only imports keep
// the modules out of the browser bundle.
import type { SkillRow } from '@credalent/assessment';
import type { AskedSkill } from '@credalent/evidence';
import { z } from 'zod';
import { MAX_REQUEST } from '@/features/ranking/domain/selection.ts';

export type Ask = { id: string; name: string };

/** A skill already asked: listed with its date, never asked again. */
export type AskedLine = { name: string; state: AskedSkill['state']; at: Date };

export type GapPerson = {
  candidateId: string;
  /** Null only if the person record is gone. */
  name: string | null;
  /** The mandatory competencies proven below the level needed; none for someone with an open request. */
  competencies: Ask[];
  /** The mandatory skills with nothing proven at the level needed, not asked yet. */
  skills: Ask[];
  asked: AskedLine[];
  /** Already has an open request for this job: skipped, and named. */
  open: boolean;
};

/**
 * Everyone on the ranking with an unmet must-have or a skill already asked, in rank order, lower-ranked included like
 * anyone else. A candidate with nothing unmet and nothing asked is not listed.
 */
export function gapPeople(input: {
  ranking: readonly { candidateId: string; missingCritical: readonly string[] }[];
  skills: readonly { candidateId: string; rows: readonly SkillRow[] }[];
  asked: readonly AskedSkill[];
  open: ReadonlySet<string>;
  /** The applicants who may be asked (not removed or archived), with their names. */
  names: ReadonlyMap<string, string | null>;
  competencies: ReadonlyMap<string, string>;
  /** The assessment's `isSkillGap`, passed in so the button and the preview share one rule. */
  isGap: (row: SkillRow) => boolean;
}): GapPerson[] {
  const rows = new Map(input.skills.map((s) => [s.candidateId, s.rows]));
  return input.ranking.flatMap(({ candidateId, missingCritical }) => {
    const name = input.names.get(candidateId);
    if (name === undefined) return [];
    const own = rows.get(candidateId) ?? [];
    const before = input.asked.filter((a) => a.candidateId === candidateId);
    const asked = before.flatMap((a) => {
      const row = own.find((r) => r.id === a.skillId);
      return row ? [{ name: row.name, state: a.state, at: a.at }] : [];
    });
    const open = input.open.has(candidateId);
    // SAFETY: mutation check: kept competencies only for someone with a cited skill row -> gaps.test.ts "nothing at all
    // behind it" failed
    const competencies = open
      ? []
      : missingCritical.flatMap((id) => {
          const label = input.competencies.get(id);
          return label === undefined ? [] : [{ id, name: label }];
        });
    const skills = open
      ? []
      : own
          .filter((r) => r.mandatory && input.isGap(r) && !before.some((a) => a.skillId === r.id))
          .map((r) => ({ id: r.id, name: r.name }));
    const missing = missingCritical.length > 0 || asked.length > 0 || skills.length > 0;
    return missing ? [{ candidateId, name, competencies, skills, asked, open }] : [];
  });
}

/** Someone the preview can draft for. */
export const toDraft = (p: GapPerson) => p.competencies.length + p.skills.length > 0;

export const draftInput = z.object({
  jobId: z.uuid(),
  picks: z
    .array(
      z.object({
        candidateId: z.uuid(),
        competencyIds: z.array(z.uuid()).max(50),
        skillIds: z.array(z.string().regex(/^(platform|workspace):[\w.-]{1,120}$/)).max(50),
      }),
    )
    .min(1)
    .max(MAX_REQUEST),
});
export type DraftInput = z.infer<typeof draftInput>;

export type GapPreview = { status: 'ready'; people: GapPerson[] } | { status: 'failed' };
/** Someone confirmed but not drafted for, with why: something changed after the preview opened. */
export type Skipped = { name: string | null; reason: 'not_assessed' | 'open_request' | 'nothing_to_request' };
export type DraftOutcome =
  | { status: 'drafted'; candidates: { candidateId: string; name: string | null }[]; skipped: Skipped[] }
  | { status: 'failed' };

/** A tick's key: one ask of one person. */
export const pickKey = (candidateId: string, kind: 'competency' | 'skill', id: string) =>
  `${candidateId} ${kind} ${id}`;

/**
 * The ticked asks as the server takes them, at most `max` people (one send's most); everyone else waits for the next
 * preview.
 */
export function picksOf(people: readonly GapPerson[], unticked: ReadonlySet<string>, max: number) {
  return people
    .filter(toDraft)
    .map((p) => ({
      candidateId: p.candidateId,
      competencyIds: p.competencies
        .filter((c) => !unticked.has(pickKey(p.candidateId, 'competency', c.id)))
        .map((c) => c.id),
      skillIds: p.skills.filter((s) => !unticked.has(pickKey(p.candidateId, 'skill', s.id))).map((s) => s.id),
    }))
    .filter((p) => p.competencyIds.length + p.skillIds.length > 0)
    .slice(0, max);
}

/** The preview as its controller hands it to the component. */
export type GapRequestsView = {
  open: boolean;
  /** Null while the preview is being read. */
  preview: GapPreview | null;
  unticked: ReadonlySet<string>;
  /** How many people the ticked asks go to, at most one send's. */
  count: number;
  /** Ticked, but past one send's most: they wait for a later preview. */
  later: ReadonlySet<string>;
  /** Who the last confirm did not draft for, and why. */
  skipped: Skipped[];
  onOpen: () => void;
  onToggle: (key: string) => void;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
};
