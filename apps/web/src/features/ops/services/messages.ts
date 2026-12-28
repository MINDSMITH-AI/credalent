'use server';

// Every change on /ops/notifications (AIV-P2-190 to AIV-P2-192). The server module checks the operator's role on each
// (server/operator.ts) and every input is checked again. Titles and texts are never logged.
import {
  BroadcastError,
  composeSchema,
  ruleChangeSchema,
  RuleError,
  type ComposeInput,
  type RuleKey,
} from '@credalent/notifications';
import { log } from '@credalent/observability';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  changeMessage,
  changeNotificationRule,
  createMessage,
  endMessage,
  platformOperator,
  sendTestMessage,
} from '@/server/operator';
import type { MessageResult, RuleResult } from '../domain/messages.ts';

const failed = () => ({ error: 'failed' as const });

async function change(work: () => Promise<unknown>, revalidate = true): Promise<MessageResult> {
  let waiting = false;
  try {
    waiting = (await work()) === 'waiting';
  } catch (error) {
    if (error instanceof BroadcastError) return { error: error.code };
    if (error instanceof z.ZodError) return { error: 'invalid' };
    // A refused role is the framework's own 403.
    if (error instanceof Error && 'digest' in error) throw error;
    log.warn({ area: 'ops', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'message change failed');
    return failed();
  }
  // 'layout' of the console when a second person was asked: its home lists the request.
  if (revalidate) revalidatePath(waiting ? '/ops' : '/ops/notifications', 'layout');
  return waiting ? { waiting } : {};
}

/**
 * A new message, or with `id` a planned one changed. For more than 500 people, counted on the server, it only asks a
 * second person (`waiting`): nothing is stored or sent until they agree.
 */
export async function saveMessage(id: string | null, input: ComposeInput): Promise<MessageResult> {
  await platformOperator('news.write');
  return change(() => {
    const values = composeSchema.parse(input);
    return id === null ? createMessage(values) : changeMessage(z.uuid().parse(id), values);
  });
}

export async function endSentMessage(id: string): Promise<MessageResult> {
  await platformOperator('news.write');
  return change(() => endMessage(z.uuid().parse(id)));
}

export async function sendMeATest(input: ComposeInput): Promise<MessageResult> {
  await platformOperator('news.write');
  return change(() => sendTestMessage(composeSchema.parse(input)), false);
}

export async function saveRule(input: { rule: RuleKey; enabled?: boolean; words?: string }): Promise<RuleResult> {
  await platformOperator('news.act_now');
  try {
    const { rule, enabled, words } = ruleChangeSchema.parse(input);
    await changeNotificationRule({
      rule,
      ...(enabled !== undefined && { enabled }),
      ...(words !== undefined && { words }),
    });
  } catch (error) {
    if (error instanceof RuleError) return { error: error.code };
    if (error instanceof Error && 'digest' in error) throw error;
    log.warn({ area: 'ops', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'rule change failed');
    return failed();
  }
  revalidatePath('/ops/notifications', 'layout');
  return {};
}
