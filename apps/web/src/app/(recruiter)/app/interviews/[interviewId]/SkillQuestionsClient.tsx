'use client';

import { useRouter } from 'next/navigation';
import { SkillQuestions } from '@/features/evidence-profile/components/SkillQuestions.tsx';
import type { SkillQuestion } from '@/features/evidence-profile/domain/skillQuestions.ts';

export function SkillQuestionsClient({ questions }: { questions: SkillQuestion[] | 'failed' }) {
  const router = useRouter();
  return <SkillQuestions questions={questions} onRetry={router.refresh} />;
}
