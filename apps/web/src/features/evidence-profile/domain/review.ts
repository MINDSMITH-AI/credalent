// The two forms a person fills on the profile: a work sample's review (AIV-P2-114) and a received assessment's or
// certificate's details (AIV-P1-561). Pure; the evidence module validates what they send.
import { z } from 'zod';

export const reviewTarget = z.object({ candidateId: z.uuid(), jobId: z.uuid(), questionId: z.uuid() });
export const credentialTarget = z.object({ candidateId: z.uuid(), jobId: z.uuid(), sourceId: z.uuid() });

export type ReviewState = { status: 'idle' | 'saved' | 'rating' | 'quote' | 'note' | 'reviewed' | 'failed' };
export type CredentialState = { status: 'idle' | 'saved' | 'details' | 'link' | 'confirmed' | 'failed' };
