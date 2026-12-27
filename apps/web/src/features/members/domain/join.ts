// Colleagues with the company's email ask to join (AIV-P2-218). Pure: no React, no I/O (ADR-003). Only types come from the
// module packages: a value would pull the module into the page's script.
import type { FeatureLock } from '@/features/shell/domain/featureLock.ts';
import { z } from 'zod';
import type { AddRole } from './addPeople.ts';
import { ADD_ROLES, JOB_SCOPED, type Option, type placeFor, type When } from './members.ts';

/** One person waiting for an answer, as the owner and admins see them. */
export type JoinRow = {
  id: string;
  name: string | null;
  email: string;
  /** The display name, else a masked email: how buttons and dialogs name them. */
  label: string;
  asked: When;
  /** They were on the team before and were removed: letting them back in is the admin's informed choice. */
  before: boolean;
};

/** The "Let colleagues join by themselves" card. */
export type JoinFacts = {
  on: boolean;
  /** The domain asking is on for; while off, the viewer's own; null when their email is a public provider's. */
  domain: string | null;
  requests: JoinRow[];
  /** What a hiring owner or interviewer can be given; read only while someone waits. */
  jobs: Option[];
  /** An agency's clients; null for an in-house team. */
  clients: Option[] | null;
};

export const switchJoinSchema = z.strictObject({ on: z.boolean() });

const ids = z.array(z.uuid()).max(200);
export const answerJoinSchema = z.discriminatedUnion('answer', [
  z.strictObject({ answer: z.literal('no'), requestId: z.uuid() }),
  z
    .strictObject({
      answer: z.literal('yes'),
      requestId: z.uuid(),
      // SAFETY: never the owner (ADR-029 point 10); the module refuses it too.
      role: z.enum(ADD_ROLES),
      jobIds: ids,
      clientIds: ids,
    })
    .refine((input) => JOB_SCOPED.includes(input.role) === input.jobIds.length + input.clientIds.length > 0, {
      path: ['jobIds'],
    }),
]);
export type AnswerJoinInput = z.infer<typeof answerJoinSchema>;

/** `gone`: the request was answered, ended or lapsed meanwhile. `publicEmail`: no company domain to turn it on for. */
export type JoinError = 'jobsRequired' | 'gone' | 'publicEmail' | 'failed';
export type JoinResult = { ok: true } | ({ ok: false } & ({ error: JoinError; feature?: undefined } | FeatureLock));

export type JoinView = {
  facts: JoinFacts;
  pending: boolean;
  onTurnOn: () => void;
  /** "Turn off" is being confirmed: waiting requests end with it. */
  turningOff: boolean;
  onTurningOff: (open: boolean) => void;
  onConfirmOff: () => Promise<boolean>;
  /** The page of requests shown, 10 at a time. */
  rows: JoinRow[];
  page: number;
  pages: number;
  onPage: (page: number) => void;
  /** The person "Yes" is being answered for: their role, their jobs and what it does to the places. */
  adding: JoinRow | null;
  onAdd: (row: JoinRow | null) => void;
  role: AddRole;
  onRole: (role: AddRole) => void;
  scoped: boolean;
  onAccess: (jobIds: string[], clientIds: string[]) => void;
  place: ReturnType<typeof placeFor> | null;
  onConfirmAdd: () => Promise<boolean>;
  onNo: (row: JoinRow) => void;
  error: JoinError | 'limit' | null;
  /** What the last change did, and how many there were: the line and the keyboard follow it. */
  said: { what: 'on' | 'off' | 'added' | 'declined'; person: string; at: number } | null;
};

/** What a signed-in person with no workspace may ask (the no-workspace page). Nothing of the workspace but its name. */
export type AskResult = { error: 'tooMany' | 'failed' | null };
/** `ask` and `waiting` are whole sentences, already translated: the page has no message provider. */
export type AskOffer = { workspaceId: string; waiting: boolean; ask: string; waitingText: string };
