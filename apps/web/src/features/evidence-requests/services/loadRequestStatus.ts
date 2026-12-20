import 'server-only';
import { REISSUABLE, type DeliveryFailure, type RequestState } from '@credalent/evidence';
import { getEvidence } from '@/server/evidence';
import { inActiveWorkspace } from '@/server/workspace';
import { openInput } from '../domain/request.ts';

/** What the profile says about the candidate's request for the job (`loadRequestStatus`). */
export type ProfileRequestStatus = {
  /** The status chip's state (AIV-P2-163), from the module's clock; null with no open request. */
  state: RequestState | null;
  /** How its email was not delivered (AIV-P1-170). */
  notDelivered: DeliveryFailure | null;
  /** When a request still waiting for her was sent (AIV-P1-466), ISO. */
  requestedAt: string | null;
  /** A link request still waiting, whose link "Make a new link" may replace (AIV-P1-204). */
  reissuable: boolean;
};

/**
 * What the profile says about the candidate's request for the job. Each null when there is none, with no workspace or
 * no request. Only for members who send requests: the evidence module authorises the read (admins and recruiters) and
 * refuses anyone else.
 */
export async function loadRequestStatus(candidateId: string, jobId: string): Promise<ProfileRequestStatus> {
  const none = { state: null, notDelivered: null, requestedAt: null, reissuable: false };
  const parsed = openInput.safeParse({ candidateId, jobId });
  if (!parsed.success) return none;
  const result = await inActiveWorkspace((ctx) =>
    getEvidence().getOpenRequest(ctx, parsed.data.candidateId, parsed.data.jobId),
  );
  const request = result?.value;
  if (!request) return none;
  return {
    state: request.state,
    notDelivered: request.status === 'sent' ? (request.deliveryFailure ?? null) : null,
    // Sent and still waiting for the candidate (AIV-P1-466): At a glance says "Evidence requested … Waiting for …".
    requestedAt: REISSUABLE.includes(request.status) ? (request.sentAt?.toISOString() ?? null) : null,
    reissuable: request.sentChannel === 'link' && REISSUABLE.includes(request.status),
  };
}
