'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { platformOperator, requeueParkedEvent } from '@/server/operator';

const parkedSchema = z.object({ workspaceId: z.uuid(), schema: z.string(), id: z.uuid() });

/** "Send again" on a parked event (AIV-P1-425). Operators only; nothing happens when it is no longer parked. */
export async function requeueEvent(form: FormData): Promise<void> {
  await platformOperator('events.requeue');
  await requeueParkedEvent(parkedSchema.parse(Object.fromEntries(form)));
  revalidatePath('/ops/events');
}
