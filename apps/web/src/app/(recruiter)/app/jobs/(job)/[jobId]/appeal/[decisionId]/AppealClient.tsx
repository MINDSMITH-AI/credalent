'use client';

import { ListingAppeal } from '@/features/listing-appeal/components/ListingAppeal.tsx';
import type { AppealPage } from '@/features/listing-appeal/domain/appeal.ts';
import { useAppealController } from '@/features/listing-appeal/hooks/useAppealController.ts';

export function AppealClient({ page }: { page: AppealPage }) {
  return <ListingAppeal page={page} view={useAppealController(page)} />;
}
