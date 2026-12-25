import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useLeaveGuard } from '@/features/forms';
import { usePending } from '@/features/pending';
import {
  check,
  emptyCompetency,
  emptySkill,
  hasProblems,
  isDirty,
  toInput,
  type CompetencyRow,
  type Problems,
  type SkillRow,
  type TemplateValues,
  withoutRow,
} from '../domain/templateForm.ts';
import type { Refusal } from '../domain/outcome.ts';
import { saveTemplate } from '../services/saveLibrary.ts';

/**
 * A role template's page form (DESIGN.md Forms): the same shape as a definition's, with repeating rows for its
 * competencies and skills. After a save the form leaves for the library.
 */
export function useTemplateFormController({
  id,
  initial,
  backHref,
}: {
  id: string | undefined;
  initial: TemplateValues;
  backHref: string;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState(initial);
  const [shown, setShown] = useState<Problems>({ rows: {} });
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [pending, run] = usePending();
  const [saved, setSaved] = useState(false);
  const [focusTick, setFocusTick] = useState(0);
  const dirty = !saved && isDirty(initial, values);
  const guard = useLeaveGuard(dirty);

  useEffect(() => {
    if (focusTick > 0) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [focusTick]);

  const change = (next: Partial<TemplateValues>) => {
    setValues((v) => ({ ...v, ...next }));
    setRefusal(null);
  };
  return {
    formRef,
    values,
    shown,
    refusal,
    pending,
    dirty,
    guard,
    onName: (name: string) => {
      change({ name });
      setShown((s) => ({ ...s, name: false }));
    },
    onSeniority: (seniority: string) => change({ seniority }),
    onBlurName: () => check(values).name && setShown((s) => ({ ...s, name: true })),
    onCompetency: (i: number, patch: Partial<CompetencyRow>) => {
      change({ competencies: values.competencies.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
      setShown((s) => ({ ...s, rows: withoutRow(s.rows, `competencies.${i}.`) }));
    },
    onAddCompetency: () => change({ competencies: [...values.competencies, emptyCompetency()] }),
    onRemoveCompetency: (i: number) => {
      change({ competencies: values.competencies.filter((_, j) => j !== i) });
      setShown((s) => ({ ...s, rows: withoutRow(s.rows, 'competencies.') }));
    },
    onSkill: (i: number, patch: Partial<SkillRow>) => {
      change({ skills: values.skills.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
      setShown((s) => ({ ...s, rows: withoutRow(s.rows, `skills.${i}.`) }));
    },
    onAddSkill: () => change({ skills: [...values.skills, emptySkill()] }),
    onRemoveSkill: (i: number) => {
      change({ skills: values.skills.filter((_, j) => j !== i) });
      setShown((s) => ({ ...s, rows: withoutRow(s.rows, 'skills.') }));
    },
    onCancel: () => guard.leaveTo(backHref),
    onSubmit: async () => {
      const problems = check(values);
      setRefusal(null);
      setShown(problems);
      if (hasProblems(problems)) return setFocusTick((n) => n + 1);
      await run(async () => {
        try {
          const result = await saveTemplate(toInput(id, values));
          if (result.ok) {
            setSaved(true);
            router.push(backHref as Route);
            return;
          }
          setRefusal(result.error);
        } catch {
          setRefusal('failed');
        }
      });
    },
  };
}
