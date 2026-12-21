import type { Route } from 'next';
import Link from 'next/link';
import type { Trail } from '@/features/interviews/domain/origin.ts';

/** The breadcrumb steps above a scorecard or live page (AIV-P1-710): where the member came from, never a fixed list. */
export function trailItems(
  trail: Trail,
  label: { jobs: string; interviews: string; candidates: string; job: string; candidate: string },
) {
  return trail.steps.map((step) => (
    // The trail's hrefs are built by resolveOrigin from ids, which typed routes cannot check.
    <Link key={step.label} href={step.href as Route}>
      {label[step.label]}
    </Link>
  ));
}
