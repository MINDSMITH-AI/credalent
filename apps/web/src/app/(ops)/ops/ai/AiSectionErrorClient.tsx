'use client';

import { useRouter } from 'next/navigation';
import { AiSectionError } from '@/features/ops/components/AiReport.tsx';

/** "Try again" reads the page again: the sections that loaded stay as they are. */
export function AiSectionErrorClient({ section }: { section: 'quality' | 'releases' | 'cost' }) {
  const router = useRouter();
  return <AiSectionError section={section} onRetry={() => router.refresh()} />;
}
