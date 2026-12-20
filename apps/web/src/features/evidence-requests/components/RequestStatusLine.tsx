'use client';

import type { DeliveryFailure, RequestState } from '@credalent/evidence';
import { useTranslations } from '@credalent/i18n/react';
import { RequestStatusChip } from './RequestStatusChip.tsx';

/**
 * The candidate's evidence request on her profile (AIV-P2-163): the one status chip with its next step, and why an email
 * was not delivered (AIV-P1-170), which is sent again from My desk. The Candidate artboard draws no request status; this
 * sits with the request's other notices above the profile. `readOnly`: the chip alone, for a hiring owner (AIV-P2-163).
 */
export function RequestStatusLine({
  state,
  failure,
  onNewLink,
  readOnly = false,
}: {
  state: RequestState;
  failure: DeliveryFailure | null;
  /** "Make a new link" for an expired link request; absent when the request takes none. */
  onNewLink?: (() => void) | undefined;
  readOnly?: boolean | undefined;
}) {
  const t = useTranslations('evidenceRequests.notDelivered');
  const action = readOnly
    ? undefined
    : state === 'expired' && onNewLink
      ? { onClick: onNewLink }
      : state === 'notDelivered'
        ? { href: '/app#needs-you' }
        : undefined;
  return (
    <div className="flex flex-col items-start gap-2">
      <RequestStatusChip state={state} action={action} />
      {!readOnly && state === 'notDelivered' && failure && <p className="text-body text-text-2">{t(failure)}</p>}
    </div>
  );
}
