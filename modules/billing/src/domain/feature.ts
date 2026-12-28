// The feature master (AIV-P5-039): the one list of what Credalent can do. Plans, subscriptions and the app's checks read
// it; paying never changes ranking, so assessment and ranking never import it (AGENTS.md 1.8).

import { PRINTABLE, printed } from './billingDetails.ts';

export const FEATURE_GROUPS = ['core', 'intake', 'evidence', 'interviews', 'branding', 'security', 'platform'] as const;
export type FeatureGroup = (typeof FEATURE_GROUPS)[number];

export const FEATURE_TYPES = ['limit', 'monthly_quota', 'on_off', 'on_off_addon', 'addon'] as const;
export type FeatureType = (typeof FEATURE_TYPES)[number];

/** Lower case words joined by a dot, such as `core.members`. Never changes once stored. */
export const FEATURE_KEY = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$/;

export const MIN_REASON_LENGTH = 10;

export type FeatureErrorCode =
  | 'key_invalid'
  | 'key_taken'
  | 'label_required'
  | 'label_unprintable'
  | 'type_invalid'
  | 'group_invalid'
  | 'routes_required'
  | 'reason_required'
  | 'not_found'
  | 'unchanged'
  | 'type_in_use';

export class FeatureError extends Error {
  readonly code: FeatureErrorCode;
  constructor(code: FeatureErrorCode) {
    super(code);
    this.name = 'FeatureError';
    this.code = code;
  }
}

/** A feature as stored. `routes` are the pages, buttons, emails and API calls it guards, as the operator wrote them. */
export type Feature = {
  key: string;
  label: string;
  group: FeatureGroup;
  type: FeatureType;
  routes: string[];
};

/** What an operator may change: everything but the key. */
export type FeatureFields = Omit<Feature, 'key'>;

/** Trims and checks the fields; throws `FeatureError`. The key is checked apart, only when a feature is added. */
export function checkFields(fields: FeatureFields): FeatureFields {
  const label = printed(fields.label);
  if (!label) throw new FeatureError('label_required');
  // An invoice prints an add-on's label (ADR-032).
  if (!PRINTABLE.test(label)) throw new FeatureError('label_unprintable');
  if (!FEATURE_GROUPS.includes(fields.group)) throw new FeatureError('group_invalid');
  if (!FEATURE_TYPES.includes(fields.type)) throw new FeatureError('type_invalid');
  const routes = [...new Set(fields.routes.map((route) => route.trim()).filter(Boolean))];
  if (routes.length === 0) throw new FeatureError('routes_required');
  return { label, group: fields.group, type: fields.type, routes };
}

export function checkKey(key: string): string {
  if (!FEATURE_KEY.test(key)) throw new FeatureError('key_invalid');
  return key;
}
