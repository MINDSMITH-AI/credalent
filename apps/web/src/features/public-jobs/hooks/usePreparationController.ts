import { useRef, useState } from 'react';
import { checkWording } from '../domain/cv-check.ts';

export function usePreparationController(skills: readonly { name: string }[]) {
  const [matches, setMatches] = useState<string[][] | null>(null);
  const [tasks, setTasks] = useState<number[]>([]);
  const input = useRef<HTMLTextAreaElement>(null);
  return {
    matches,
    tasks,
    input,
    runCheck: () => {
      const field = input.current;
      if (!field?.value.trim()) {
        field?.focus();
        return;
      }
      setMatches(checkWording(field.value, skills));
      field.value = '';
    },
    reset: () => setMatches(null),
    onToggle: (i: number) =>
      setTasks((previous) => (previous.includes(i) ? previous.filter((x) => x !== i) : [...previous, i])),
  };
}
