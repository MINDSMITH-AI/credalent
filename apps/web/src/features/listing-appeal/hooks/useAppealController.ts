import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { AppealFormView, AppealIds, AppealProblem } from '../domain/appeal.ts';
import { sendAppeal } from '../services/sendAppeal.ts';

/** The appeal form (AIV-P5-062). A failed send keeps what was typed; a sent one reloads the page, which shows it. */
export function useAppealController({ jobId, decisionId }: AppealIds): AppealFormView {
  const router = useRouter();
  const [explanation, setExplanation] = useState('');
  const [tried, setTried] = useState(false);
  const [problem, setProblem] = useState<AppealProblem | null>(null);
  const [pending, run] = usePending();
  return {
    explanation,
    onExplanationChange: setExplanation,
    blank: tried && !explanation.trim(),
    problem,
    pending,
    onSubmit: () => {
      setTried(true);
      if (!explanation.trim()) return;
      void run(async () => {
        setProblem(null);
        const result = await sendAppeal({ jobId, decisionId, explanation }).catch(
          () => ({ ok: false, error: 'failed' }) as const,
        );
        if (result.ok) router.refresh();
        else setProblem(result.error);
      });
    },
  };
}
