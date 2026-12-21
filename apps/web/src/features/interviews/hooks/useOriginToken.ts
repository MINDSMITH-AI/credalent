import { usePathname, useSearchParams } from 'next/navigation';
import { encodeOrigin, originOfPage } from '../domain/origin.ts';

/** The origin token of the page being viewed (AIV-P1-710): what its scorecard links carry so "Save and close" returns here. */
export function useOriginToken(): string | undefined {
  const origin = originOfPage(usePathname(), useSearchParams());
  return origin ? encodeOrigin(origin) : undefined;
}
