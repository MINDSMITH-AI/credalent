import type { Tx } from '@credalent/db/client';
import { and, desc, eq, ne } from 'drizzle-orm';
import type { TemplateName } from '../domain/email.ts';
import { message } from './schema.ts';

// The emails named to support as they are: about the workspace, its members and its jobs. Every other template says
// something about a candidate (a stage, an answer, a score, a decision) by its name and time, so it reads as one neutral
// key; a new template is hidden until someone adds it here.
const SHOWN = new Set([
  'member-invitation',
  'rubric-approval',
  'rubric-approved',
  'rubric-returned',
  'workspace-approved',
  'workspace-rejected',
  'role-family-request',
  'listing-moderated',
  'needs-you',
  'support-access-request',
  'invoice',
  // AIV-P2-204: an operator's help to a member, queued in the company's tenant; it says nothing about a candidate.
  'sign-in-help',
] as const satisfies readonly TemplateName[]);
export type SupportTemplate = (typeof SHOWN extends Set<infer T> ? T : never) | 'candidate-email';
const shownAs = (template: string) =>
  (SHOWN as ReadonlySet<string>).has(template) ? (template as SupportTemplate) : 'candidate-email';

/**
 * The workspace's email deliveries for support (AIV-P5-083, ADR-030 point 3): never a recipient, its hash, a subject or
 * a body.
 * shortcut: the newest 200 only; page in the query when support needs older ones.
 */
export const supportDeliveriesAsSystem = async (tx: Tx, workspaceId: string) =>
  (
    await tx
      .select({
        messageId: message.id,
        template: message.template,
        status: message.status,
        at: message.createdAt,
        sentAt: message.sentAt,
      })
      .from(message)
      // A held row is never sent itself and only evidence requests have one, so it is not a delivery and would tell.
      .where(and(eq(message.workspaceId, workspaceId), ne(message.status, 'held')))
      .orderBy(desc(message.createdAt), desc(message.id))
      .limit(200)
  ).map((row) => ({ ...row, template: shownAs(row.template) }));
