'use client';

import { Countries } from '@/features/ops/components/Countries.tsx';
import type { CountriesPage } from '@/features/ops/domain/countries.ts';
import { useCountriesController } from '@/features/ops/hooks/useCountriesController.ts';

export function CountriesClient(page: CountriesPage) {
  return <Countries {...useCountriesController(page)} />;
}
