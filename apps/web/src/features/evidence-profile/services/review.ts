'use server';

import { auditReasonSchema } from '@credalent/audit';
import { EvidenceError } from '@credalent/evidence';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { getEvidence } from '@/server/evidence';
import { inActiveWorkspace } from '@/server/workspace';
import { credentialTarget, reviewTarget, type CredentialState, type ReviewState } from '../domain/review.ts';

const text = (form: FormData, name: string) => String(form.get(name) ?? '').trim();

// The error's name only: its detail could repeat a quote or an issuer (AGENTS.md 1.2).
function refused(area: string, error: unknown): void {
  unstable_rethrow(error);
  if (error instanceof ForbiddenError) forbidden();
  if (error instanceof EvidenceError && error.code === 'not_found') notFound();
  log.warn({ area: 'evidence-profile', 'error.type': error instanceof Error ? error.name : 'unknown' }, area);
}

/**
 * "Review work sample" (AIV-P2-114): the evidence module authorises it (anyone who may submit a scorecard on the job),
 * checks the quote against the stored answer, and audits it.
 */
export async function reviewWorkSample(target: unknown, _: ReviewState, form: FormData): Promise<ReviewState> {
  const where = reviewTarget.safeParse(target);
  if (!where.success) notFound();
  const input = { rating: text(form, 'rating'), quote: text(form, 'quote'), note: text(form, 'note') };
  if (!input.rating) return { status: 'rating' };
  // Said on its own field: the note is the audit note, which holds no email address or phone number.
  if (input.note && !auditReasonSchema.safeParse(input.note).success) return { status: 'note' };
  try {
    if (!(await inActiveWorkspace((ctx) => getEvidence().reviewWorkSample(ctx, where.data, input)))) forbidden();
  } catch (error) {
    if (error instanceof EvidenceError && (error.code === 'work_quote' || error.code === 'work_review'))
      return { status: 'quote' };
    if (error instanceof EvidenceError && error.code === 'work_reviewed') return { status: 'reviewed' };
    refused('work sample review failed', error);
    return { status: 'failed' };
  }
  revalidatePath('/app', 'layout');
  return { status: 'saved' };
}

/** "Record details" of a received assessment or certificate (AIV-P1-561). Admins and recruiters; audited. */
export async function recordCredential(target: unknown, _: CredentialState, form: FormData): Promise<CredentialState> {
  const where = credentialTarget.safeParse(target);
  if (!where.success) notFound();
  const input = {
    issuer: text(form, 'issuer'),
    name: text(form, 'name'),
    awardedOn: text(form, 'awardedOn') || null,
    verificationUrl: text(form, 'verificationUrl') || null,
    confirmed: form.get('confirmed') === 'on',
    supportsItemId: text(form, 'supportsItemId') || null,
  };
  if (input.confirmed && !input.verificationUrl) return { status: 'link' };
  try {
    if (!(await inActiveWorkspace((ctx) => getEvidence().recordCredential(ctx, where.data, input)))) forbidden();
  } catch (error) {
    if (error instanceof EvidenceError && error.code === 'credential') return { status: 'details' };
    if (error instanceof EvidenceError && error.code === 'credential_confirmed') return { status: 'confirmed' };
    refused('credential record failed', error);
    return { status: 'failed' };
  }
  revalidatePath('/app', 'layout');
  return { status: 'saved' };
}
