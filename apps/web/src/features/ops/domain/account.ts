// A workspace's account actions (AIV-P5-057): change plan or seats, extend the trial. Pure: no React, no I/O (ADR-003).
import {
  CHANGE_WHEN,
  SubscriptionError,
  type ChangeWhen,
  type DeleteSubscriptionPreview,
  type EndSubscriptionPreview,
  type PlanChangePreview,
  type SubscriptionErrorCode,
  type SubscriptionOverview,
} from '@credalent/billing';
import { canExtend, extendedTrialEnd, TRIAL_EXTENSIONS, type TrialExtension } from '@credalent/workspaces';
import { z } from 'zod';

export { canExtend, extendedTrialEnd, SubscriptionError, TRIAL_EXTENSIONS };
export type {
  ChangeWhen,
  DeleteSubscriptionPreview,
  EndSubscriptionPreview,
  PlanChangePreview,
  SubscriptionOverview,
  TrialExtension,
};

/** The preview's request. An amount sent with it is dropped here: the server computes every amount from the plan. */
export const planChangeSchema = z.object({
  workspaceId: z.uuid(),
  planId: z.uuid(),
  members: z.number().int(),
  when: z.enum(CHANGE_WHEN),
});
export type PlanChangeRequest = z.input<typeof planChangeSchema>;

export const confirmPlanChangeSchema = planChangeSchema.extend({
  requestKey: z.uuid(),
  basedOn: z.number().int().min(0),
  effectiveOn: z.iso.date(),
  reason: z.string().max(500),
});
export type ConfirmPlanChangeRequest = z.input<typeof confirmPlanChangeSchema>;

/** "End subscription" (AIV-P5-079): the workspace and the first day it reads the default plan. */
export const endSubscriptionSchema = z.object({ workspaceId: z.uuid(), endsOn: z.iso.date() });
export type EndSubscriptionRequest = z.input<typeof endSubscriptionSchema>;
export const confirmEndSubscriptionSchema = endSubscriptionSchema.extend({ reason: z.string().max(500) });
export type ConfirmEndSubscriptionRequest = z.input<typeof confirmEndSubscriptionSchema>;

export const extendTrialSchema = z.object({
  workspaceId: z.uuid(),
  days: z.union([z.literal(TRIAL_EXTENSIONS[0]), z.literal(TRIAL_EXTENSIONS[1])]),
  expectedEndsOn: z.iso.date(),
  reason: z.string().max(500),
});
export type ExtendTrialRequest = z.input<typeof extendTrialSchema>;

/** An expected refusal of a change of plan: a code, with the members in use for the seat floor. */
/** `failed`: the request itself did not go through. */
export type PlanRefusal = { error: SubscriptionErrorCode | 'failed'; seats?: number | undefined };
export type PlanResult<T> = { ok: true; value: T } | ({ ok: false } & PlanRefusal);

/** The plans a workspace can move to, by opaque id and name. */
export type PlanOption = { id: string; name: string };

export type ChangePlanView = {
  plans: PlanOption[];
  /** The renewal day, for "At the next renewal (1 December)". */
  renewsOn: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  planId: string;
  onPlanChange: (planId: string) => void;
  members: string;
  onMembersChange: (members: string) => void;
  when: ChangeWhen;
  onWhenChange: (when: ChangeWhen) => void;
  onPreview: () => void;
  previewing: boolean;
  preview: PlanChangePreview | null;
  refusal: PlanRefusal | null;
  reason: string;
  onReasonChange: (reason: string) => void;
  canConfirm: boolean;
  onConfirm: () => Promise<boolean>;
  done: boolean;
};

export type EndSubscriptionView = {
  /** An end is recorded: only the confirmation of it stays, with no way to open the dialog again. */
  ended: boolean;
  /** The server's Gulf day: the earliest day a subscription can end. */
  today: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  endsOn: string;
  onEndsOnChange: (endsOn: string) => void;
  onPreview: () => void;
  previewing: boolean;
  preview: EndSubscriptionPreview | null;
  refusal: PlanRefusal | null;
  reason: string;
  onReasonChange: (reason: string) => void;
  canConfirm: boolean;
  onConfirm: () => Promise<boolean>;
  done: boolean;
};

export type ExtendTrialView = {
  name: string;
  endsOn: string;
  /** The end day the chosen days give; null when they would pass 30 days in all. */
  newEndsOn: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  days: TrialExtension;
  onDaysChange: (days: TrialExtension) => void;
  reason: string;
  onReasonChange: (reason: string) => void;
  canConfirm: boolean;
  onConfirm: () => Promise<void>;
  done: boolean;
};

/** Delete or restore a subscription, and take back a planned end (AIV-P2-240). */
export const subscriptionRemovalSchema = z.object({
  workspaceId: z.uuid(),
  subscriptionId: z.uuid(),
  reason: z.string().max(500),
});
export type SubscriptionRemovalRequest = z.input<typeof subscriptionRemovalSchema>;
export const cancelEndSchema = z.object({ workspaceId: z.uuid(), endsOn: z.iso.date(), reason: z.string().max(500) });
export type CancelEndRequest = z.input<typeof cancelEndSchema>;
