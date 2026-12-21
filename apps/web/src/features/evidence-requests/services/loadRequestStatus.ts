import 'server-only';
import { REISSUABLE, type DeliveryFailure, type RequestState } from '@credalent/evidence';
import { ForbiddenError } from '@credalent/workspaces';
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
  /**
   * A request still waiting whose link "Make a new link" may replace: sent by link (AIV-P1-204), or by email with its
   * link expired (AIV-P2-163).
   */
  reissuable: boolean;
  /** The chip alone, with no next step: a hiring owner sees where the request stands and acts on nothing (AIV-P2-163). */
  readOnly?: true;
};

const none = { state: null, notDelivered: null, requestedAt: null, reissuable: false };

/**
 * What the profile says about the candidate's request for the job. Each null when there is none, with no workspace or
 * no request. Only for members who send requests: the evidence module authorises the read (admins and recruiters) and
 * refuses anyone else.
 */
export async function loadRequestStatus(candidateId: string, jobId: string): Promise<ProfileRequestStatus> {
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
    reissuable: REISSUABLE.includes(request.status) && (request.sentChannel === 'link' || request.state === 'expired'),
  };
}

/**
 * The status chip alone for a member who does not send requests (AIV-P2-163): a hiring owner granted the job sees where
 * the candidate's request stands, never its message, items or answers; the evidence module authorises the read and
 * refuses interviewers, who get no chip.
 */
export async function loadRequestState(candidateId: string, jobId: string): Promise<ProfileRequestStatus> {
  const parsed = openInput.safeParse({ candidateId, jobId });
  if (!parsed.success) return none;
  const result = await inActiveWorkspace((ctx) =>
    getEvidence()
      .getRequestState(ctx, parsed.data.candidateId, parsed.data.jobId)
      // Caught inside: past `inActiveWorkspace` a refusal is the 403 page, and an interviewer must keep the profile.
      // SAFETY: mutation check: removed this catch (the refusal left inActiveWorkspace) -> loadRequestStatus.test.ts "an interviewer keeps the profile" failed
      .catch((error: unknown) => {
        if (error instanceof ForbiddenError) return null;
        throw error;
      }),
  );
  return result?.value ? { ...none, state: result.value, readOnly: true } : none;
}
