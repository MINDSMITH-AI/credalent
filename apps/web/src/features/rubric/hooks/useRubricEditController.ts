import { nameKey, type Competency, type RubricSkillView, type SkillRequirement } from '@credalent/jobs';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { saveFailure } from '@/features/shell/domain/saveFailure.ts';
import {
  canSave,
  newCompetency,
  skillIssue,
  toRequirement,
  weightsTotal,
  type RubricEditorView,
  type RubricView,
  type SkillOption,
} from '../domain/rubric.ts';
import { saveRubricDraft } from '../services/saveRubricDraft.ts';

/** A skill the recruiter adds: desirable at Proficient, under the first competency, with no weight. */
const newSkill = (option: SkillOption, competency: string): RubricSkillView => ({
  skillKey: option.key,
  source: option.source,
  name: option.name,
  aliases: [],
  category: 'technical',
  levelText: '',
  pinned: false,
  competencies: competency ? [competency] : [],
  levelNeeded: 3,
  type: 'desirable',
  weightPercent: null,
});

/** What Save would store, to tell whether anything differs from what is stored (AIV-P1-765). */
const content = (successStatement: string, competencies: Competency[], skills: RubricSkillView[]) =>
  JSON.stringify([successStatement, competencies, skills.map(toRequirement)]);

/**
 * Edit mode of the rubric page (AIV-P1-013): a local copy of the open version (or the approved one), saved as the draft
 * or saved and sent for approval. Nothing changes on the server until the recruiter saves. Its skill requirements
 * (AIV-P1-560) are saved with it and never touch a competency's weight.
 */
export function useRubricEditController(
  jobId: string,
  edit: RubricView['edit'],
  options: SkillOption[] = [],
): RubricEditorView {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [competencies, setCompetencies] = useState<Competency[]>([]);
  const [skills, setSkills] = useState<RubricSkillView[]>([]);
  const [successStatement, setSuccessStatement] = useState('');
  const [base, setBase] = useState(edit?.base);
  const [stored, setStored] = useState('');
  const [status, setStatus] = useState<RubricEditorView['status']>('idle');
  const [pending, startTransition] = useTransition();

  const change = (index: number, patch: Partial<Competency>) => {
    const was = competencies[index]?.name;
    setCompetencies((list) => list.map((c, i) => (i === index ? { ...c, ...patch } : c)));
    // A skill follows its competency's new name; a removed name leaves it under none until the recruiter chooses.
    if (was !== undefined && patch.name !== undefined)
      setSkills((list) =>
        list.map((s) => ({
          ...s,
          competencies: s.competencies.map((c) => (nameKey(c) === nameKey(was) ? (patch.name ?? c) : c)),
        })),
      );
    setStatus('idle');
  };
  const changeSkill = (index: number, patch: Partial<SkillRequirement>) => {
    setSkills((list) => list.map((s, i) => (i === index ? { ...s, ...patch } : s)));
    setStatus('idle');
  };
  const issue = skillIssue(skills, competencies);

  const save = (submit: boolean) =>
    startTransition(async () => {
      if (!base) return;
      const sent = content(successStatement, competencies, skills);
      let result;
      try {
        result = await saveRubricDraft({
          jobId,
          base,
          successStatement,
          competencies,
          skills: skills.map(toRequirement),
          submit,
        });
      } catch (error) {
        // A throw would reach the error boundary and take the edits with it; keep them and say so.
        return setStatus(saveFailure(error));
      }
      if ('error' in result) return setStatus(result.error);
      setBase(result.base);
      setStored(sent);
      setStatus(submit ? 'sent' : 'saved');
      if (submit) setEditing(false);
      router.refresh();
    });

  return {
    editing,
    competencies,
    skills,
    skillIssue: issue,
    skillOptions: options.filter((o) => !skills.some((s) => s.skillKey === o.key)),
    successStatement,
    total: weightsTotal(competencies),
    canSave: canSave(competencies) && !issue && !pending,
    pending,
    status,
    dirty: content(successStatement, competencies, skills) !== stored,
    onStart: () => {
      if (!edit) return;
      setCompetencies(edit.competencies);
      setSkills(edit.skills ?? []);
      setSuccessStatement(edit.successStatement);
      setBase(edit.base);
      setStored(content(edit.successStatement, edit.competencies, edit.skills ?? []));
      setStatus('idle');
      setEditing(true);
    },
    onCancel: () => setEditing(false),
    onChange: change,
    onAdd: () => {
      setCompetencies((list) => [...list, newCompetency()]);
      setStatus('idle');
    },
    onRemove: (index: number) => {
      setCompetencies((list) => list.filter((_, i) => i !== index));
      setStatus('idle');
    },
    onSkillChange: changeSkill,
    onSkillAdd: (option: SkillOption) => {
      setSkills((list) => [...list, newSkill(option, competencies[0]?.name ?? '')]);
      setStatus('idle');
    },
    onSkillRemove: (index: number) => {
      setSkills((list) => list.filter((_, i) => i !== index));
      setStatus('idle');
    },
    onSuccessStatement: (value: string) => {
      setSuccessStatement(value);
      setStatus('idle');
    },
    onSave: () => save(false),
    onSend: () => save(true),
  };
}
