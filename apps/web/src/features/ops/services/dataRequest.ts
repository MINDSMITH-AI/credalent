'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { closePrivacyRequest, platformOperator, sendPrivacyRequest } from '@/server/operator';
import { closeCorrectionSchema, type CloseCorrectionRequest } from '../domain/privacy.ts';

// "Send to the workspaces" and "Close request" (AIV-P5-061). Operators only; the operator comes from the session. `gone`
// when the request no longer waits for this, so nothing was done.

const done = (result: 'sent' | 'gone') => {
  // Not for `gone`: the new row would drop the card that says so; it refreshes when it is closed.
  if (result !== 'gone') revalidatePath('/ops/privacy');
  return result === 'gone' ? ('gone' as const) : ('started' as const);
};

export async function sendCorrection(requestId: string): Promise<'started' | 'gone'> {
  await platformOperator('privacy.handle');
  return done(await sendPrivacyRequest(z.uuid().parse(requestId)));
}

export async function closeCorrection(input: CloseCorrectionRequest): Promise<'closed' | 'gone'> {
  await platformOperator('privacy.handle');
  const result = await closePrivacyRequest(closeCorrectionSchema.parse(input));
  if (result !== 'gone') revalidatePath('/ops/privacy');
  return result;
}
