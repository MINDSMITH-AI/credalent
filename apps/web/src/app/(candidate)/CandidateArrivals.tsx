'use client';

import { notificationsHref } from '@/features/candidate-shell/domain/links.ts';
import { useNeedsYouArrivals } from '@/features/candidate-notifications/hooks/useNeedsYouArrivals.ts';
import { ArrivalToast } from '@/features/polling/components/ArrivalToast.tsx';

/** The signed-in candidate's pop-up when something new needs them (AIV-P2-247). */
export function CandidateArrivals({ drawn }: { drawn: number | null }) {
  const view = useNeedsYouArrivals(drawn);
  return <ArrivalToast count={view.arrived} onSeen={view.onSeen} href={notificationsHref} />;
}
