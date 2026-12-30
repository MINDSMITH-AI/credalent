// Its own file: the subscription and its extras both refuse with it.
export type SubscriptionErrorCode =
  | 'workspace_invalid'
  | 'workspace_not_found'
  | 'workspace_has_subscription'
  | 'plan_invalid'
  | 'plan_not_found'
  | 'plan_not_on_sale'
  | 'members_invalid'
  | 'period_invalid'
  | 'starts_on_invalid'
  | 'payment_invalid'
  | 'vat_missing'
  | 'account_invalid'
  | 'account_not_found'
  | 'already_plus'
  | 'ends_on_required'
  | 'ends_on_invalid'
  | 'reason_required'
  | 'reason_has_contact'
  | 'addon_not_offered'
  | 'override_unknown'
  | 'override_value_invalid'
  | 'override_ends_on_required'
  | 'override_ends_on_invalid'
  | 'override_conflict'
  | 'no_subscription'
  | 'already_ended'
  | 'seats_in_use'
  | 'unchanged'
  | 'changed'
  | 'places_not_more'
  | 'change_pending'
  | 'invoiced'
  | 'not_deleted'
  | 'no_planned_end'
  | 'end_arrived';

export class SubscriptionError extends Error {
  readonly code: SubscriptionErrorCode;
  /** The feature an `addon_*` or `override_*` refusal is about; undefined for every other code. */
  readonly featureKey: string | undefined;
  /** The members in use a `seats_in_use` refusal is about; undefined for every other code. */
  readonly seatsInUse: number | undefined;
  constructor(code: SubscriptionErrorCode, featureKey?: string, seatsInUse?: number) {
    super(code);
    this.seatsInUse = seatsInUse;
    this.name = 'SubscriptionError';
    this.code = code;
    this.featureKey = featureKey;
  }
}
