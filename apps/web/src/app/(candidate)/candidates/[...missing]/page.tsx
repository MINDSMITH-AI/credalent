import { notFound } from 'next/navigation';
import { candidateSite } from '@/server/flags';

// An address under /candidates that no page owns: Next sends it to the root not-found page, so this catch-all hands it
// to the candidate site's own (AIV-P1-346). Public, and it shows nothing.
export default function Missing() {
  candidateSite();
  notFound();
}
