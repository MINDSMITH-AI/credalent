import type { getTranslations } from '@credalent/i18n';
import { z } from 'zod';
import { clientLabel, type McpClient } from '@/features/mcp/domain/tools.ts';

// The confirm page of a change ChatGPT or Claude prepared (AIV-P1-548). Pure: no React, no I/O (ADR-003).

type T = Awaited<ReturnType<typeof getTranslations>>;

export const confirmationId = z.uuid();

/** What the page says; only `ready` has something to confirm. `summary` is the preview, or what the change did. */
export type ConfirmView = { status: 'ready' | 'done' | 'stale' | 'refused'; message: string; summary: string | null };

type Step = { client: McpClient } & ({ status: 'ready' | 'done'; tool: string; summary: string } | { status: 'stale' });

/** A used, expired and changed preview read the same: the way on is the same, and nothing about the candidate shows. */
export function confirmView(t: T, step: Step): ConfirmView {
  const client = clientLabel(t, step.client);
  if (step.status === 'stale') return { status: 'stale', message: t('mcpConfirm.stale', { client }), summary: null };
  if (step.status === 'ready')
    return { status: 'ready', message: t('mcpConfirm.ready', { client }), summary: step.summary };
  // Choosing for interview contacts nobody, so it never says "Sent".
  const done = step.tool === 'choose_for_interview' ? 'chosen' : 'sent';
  return { status: 'done', message: t(`mcpConfirm.${done}`, { client }), summary: step.summary };
}

/** The tool refused the change as things now stand (email turned off, a closed job): its own sentence. */
export const refusedView = (message: string): ConfirmView => ({ status: 'refused', message, summary: null });
