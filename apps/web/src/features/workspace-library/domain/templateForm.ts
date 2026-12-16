import {
  SENIORITY_LEVELS,
  templateInputSchema,
  type Library,
  type RoleTemplate,
  type TemplateInput,
} from '@credalent/jobs';
import type { LeaveGuard, Refusal } from './outcome.ts';

// A role template's page form (AIV-P1-559): its competencies and skills are chosen from the library read, each with a
// level and, for a competency, a weight and a type. Pure: no React, no I/O (ADR-003).

export type CompetencyRow = {
  ref: string;
  levelNeeded: number;
  weightPercent: string;
  type: 'mandatory' | 'desirable';
};
export type SkillRow = { ref: string; levelNeeded: number };
export type TemplateValues = {
  name: string;
  /** "track:level" or '' for none. */
  seniority: string;
  competencies: CompetencyRow[];
  skills: SkillRow[];
};

/** One library entry as a select option: private ones first say so. */
export type Option = { value: string; label: string };

/** A competency is chosen by "source|pack|key", a skill by "source|key": a platform entry, or a private one. */
export const competencyRef = (e: Library['competencies'][number]) =>
  `${e.origin === 'new' ? 'workspace' : 'platform'}|${e.packKey}|${e.key}`;
export const skillRef = (e: Library['skills'][number]) => `${e.origin === 'new' ? 'workspace' : 'platform'}|${e.key}`;

/** The entries a template may name: offered platform ones and the workspace's private ones (an orphan is left out). */
export const competencyOptions = (library: Library, privateLabel: string): Option[] =>
  library.competencies
    .filter((e) => !e.orphan)
    .map((e) => ({ value: competencyRef(e), label: e.origin === 'new' ? `${e.name} (${privateLabel})` : e.name }));
export const skillOptions = (library: Library, privateLabel: string): Option[] =>
  library.skills
    .filter((e) => !e.orphan)
    .map((e) => ({ value: skillRef(e), label: e.origin === 'new' ? `${e.name} (${privateLabel})` : e.name }));

/** The seniority choices: both tracks, each level in its track's order. */
export const seniorityValues = Object.entries(SENIORITY_LEVELS).flatMap(([track, levels]) =>
  levels.map((level) => ({ track, level, value: `${track}:${level}` })),
);

/** What the template form shows and calls: the controller's view (`useTemplateFormController`). */
export type TemplateFormView = {
  formRef: { current: HTMLFormElement | null };
  values: TemplateValues;
  shown: Problems;
  refusal: Refusal | null;
  pending: boolean;
  dirty: boolean;
  guard: LeaveGuard;
  onName: (name: string) => void;
  onSeniority: (seniority: string) => void;
  onBlurName: () => void;
  onCompetency: (i: number, patch: Partial<CompetencyRow>) => void;
  onAddCompetency: () => void;
  onRemoveCompetency: (i: number) => void;
  onSkill: (i: number, patch: Partial<SkillRow>) => void;
  onAddSkill: () => void;
  onRemoveSkill: (i: number) => void;
  onCancel: () => void;
  onSubmit: () => Promise<void>;
};

export const emptyCompetency = (): CompetencyRow => ({
  ref: '',
  levelNeeded: 3,
  weightPercent: '10',
  type: 'mandatory',
});
export const emptySkill = (): SkillRow => ({ ref: '', levelNeeded: 3 });

export const initialTemplate = (template: RoleTemplate | null): TemplateValues => ({
  name: template?.name ?? '',
  seniority: template?.seniority ? `${template.seniority.track}:${template.seniority.level}` : '',
  competencies: (template?.competencies ?? []).map((c) => ({
    ref: `${c.source}|${c.packKey}|${c.key}`,
    levelNeeded: c.levelNeeded,
    weightPercent: String(c.weightPercent),
    type: c.type,
  })),
  skills: (template?.skills ?? []).map((s) => ({ ref: `${s.source}|${s.key}`, levelNeeded: s.levelNeeded })),
});

export const isDirty = (initial: TemplateValues, values: TemplateValues) =>
  JSON.stringify(initial) !== JSON.stringify(values);

export function toInput(id: string | undefined, values: TemplateValues): TemplateInput {
  const [track, level] = values.seniority.split(':');
  return {
    ...(id && { id }),
    name: values.name.trim(),
    seniority: track && level ? { track: track as 'individual', level } : null,
    competencies: values.competencies.map((c) => {
      const [source, packKey, key] = c.ref.split('|');
      return {
        source: source === 'workspace' ? 'workspace' : 'platform',
        packKey: packKey ?? '',
        key: key ?? '',
        levelNeeded: c.levelNeeded,
        weightPercent: Number(c.weightPercent),
        type: c.type,
      };
    }),
    skills: values.skills.map((s) => {
      const [source, key] = s.ref.split('|');
      return { source: source === 'workspace' ? 'workspace' : 'platform', key: key ?? '', levelNeeded: s.levelNeeded };
    }),
  };
}

export type Problems = { name?: boolean; competencies?: boolean; rows: Record<string, true> };

/** The row problems without those of one row (its field was edited, so its message clears). */
export const withoutRow = (rows: Problems['rows'], prefix: string): Problems['rows'] =>
  Object.fromEntries(Object.entries(rows).filter(([k]) => !k.startsWith(prefix)));

/** What to fix: a name, one to thirty competencies, and per row a chosen entry and a weight from 1 to 100. */
export function check(values: TemplateValues): Problems {
  const problems: Problems = { rows: {} };
  const result = templateInputSchema.safeParse(toInput(undefined, values));
  if (result.success) return problems;
  for (const issue of result.error.issues) {
    const [head, index, field] = issue.path;
    if (head === 'name') problems.name = true;
    else if (head === 'competencies' && index === undefined) problems.competencies = true;
    else if (typeof index === 'number') problems.rows[`${String(head)}.${index}.${String(field)}`] = true;
  }
  return problems;
}

export const hasProblems = (p: Problems) => !!p.name || !!p.competencies || Object.keys(p.rows).length > 0;
