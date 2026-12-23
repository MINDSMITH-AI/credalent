// The feature master list and its add and edit form (AIV-P5-039). Pure: no React, no I/O (ADR-003).
import {
  FEATURE_GROUPS,
  FEATURE_KEY,
  FEATURE_TYPES,
  MIN_REASON_LENGTH,
  type Feature,
  type FeatureErrorCode,
  type FeatureGroup,
  type FeatureType,
} from '@credalent/billing';
import { z } from 'zod';
import { featureCell, type Plan } from './plans.ts';

export { FEATURE_GROUPS, FEATURE_TYPES };
export type { Feature, FeatureErrorCode };

const reason = z.string().trim().min(MIN_REASON_LENGTH).max(500);
const fields = z.object({
  label: z.string().trim().min(1).max(80),
  group: z.enum(FEATURE_GROUPS),
  type: z.enum(FEATURE_TYPES),
  routes: z.array(z.string().trim().min(1).max(200)).min(1).max(20),
});

/** The request of "Add a feature", checked again on the server. Strict: a field it does not know is refused. */
export const addFeatureSchema = fields.extend({ key: z.string().regex(FEATURE_KEY).max(60), reason }).strict();
export type AddFeatureRequest = z.input<typeof addFeatureSchema>;

/** The request of "Edit": `key` names the feature and is never changed; a field it does not know is refused. */
export const editFeatureSchema = fields.extend({ key: z.string().max(60), reason }).strict();
export type EditFeatureRequest = z.input<typeof editFeatureSchema>;

/** What the server action answers: an expected refusal is a code, never a thrown message. */
export type FeatureResult = { ok: true } | { ok: false; error: FeatureErrorCode };

/** The form's text fields; `routes` is one route per line. */
export type FeatureFormValues = {
  label: string;
  key: string;
  group: FeatureGroup | '';
  type: FeatureType | '';
  routes: string;
};
export const EMPTY_FORM: FeatureFormValues = { label: '', key: '', group: '', type: '', routes: '' };

export const formOf = (feature: Feature): FeatureFormValues => ({
  label: feature.label,
  key: feature.key,
  group: feature.group,
  type: feature.type,
  routes: feature.routes.join('\n'),
});

export const routesOf = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

export type FormField = 'label' | 'key' | 'group' | 'type' | 'routes';
export type FormErrors = Partial<Record<FormField, FeatureErrorCode>>;

/** What is wrong with the form before anything is sent. The key is checked only when adding (it never changes after). */
export function checkForm(values: FeatureFormValues, mode: 'add' | 'edit'): FormErrors {
  return {
    ...(!values.label.trim() && { label: 'label_required' }),
    ...(mode === 'add' && !FEATURE_KEY.test(values.key.trim()) && { key: 'key_invalid' }),
    ...(!values.group && { group: 'group_invalid' }),
    ...(!values.type && { type: 'type_invalid' }),
    ...(routesOf(values.routes).length === 0 && { routes: 'routes_required' }),
  };
}

/** The field a server refusal belongs to; null for one that is about the whole change (reason, not found, unchanged). */
export const fieldOf = (code: FeatureErrorCode): FormField | null =>
  (
    ({
      key_invalid: 'key',
      key_taken: 'key',
      label_required: 'label',
      type_invalid: 'type',
      group_invalid: 'group',
      routes_required: 'routes',
    }) as const
  )[code as 'key_invalid'] ?? null;

/**
 * Workspaces that have a feature: those on a plan that switches it on or sets it above 0 (Members and Live jobs from the
 * plan's own fields). Only the plan is read: an add-on a workspace bought is not counted, and one whose override turns
 * the feature off still is.
 * shortcut: bought add-ons and agreed overrides are not counted, count them per feature with the impact preview
 * (AIV-P5-044, #1358) or when the first subscription holds one
 */
export function workspacesWith(feature: Feature, plans: readonly Plan[], perPlan: Record<string, number>): number {
  return plans.reduce((total, plan) => {
    const cell = featureCell(plan, feature);
    const has =
      cell.kind === 'included' ||
      cell.kind === 'any' ||
      cell.kind === 'unlimited' ||
      (cell.kind === 'number' && cell.value > 0);
    return has ? total + (perPlan[plan.id] ?? 0) : total;
  }, 0);
}

/** The page's tiles counted from the master. A count of what is stored is observed. */
export function featureTiles(features: readonly Feature[]) {
  const addOns = features.filter((f) => f.type === 'addon' || f.type === 'on_off_addon');
  return {
    features: features.length,
    groups: new Set(features.map((f) => f.group)).size,
    addOns: addOns.length,
    addOnLabels: addOns.map((f) => f.label),
    routes: features.reduce((total, f) => total + f.routes.length, 0),
  };
}

/** The add or edit card's view model. */
export type FeatureFormView = {
  mode: 'add' | 'edit';
  /** The stored label of the feature being edited: the card's name does not change as the label is typed. */
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  values: FeatureFormValues;
  onChange: (field: FormField, value: string) => void;
  errors: FormErrors;
  /** A refusal about the whole change, not a field (a missing reason, a feature that is gone). */
  failure: FeatureErrorCode | null;
  reason: string;
  onReasonChange: (reason: string) => void;
  canConfirm: boolean;
  onConfirm: () => Promise<boolean>;
  /** The label just added or saved; null before. */
  done: string | null;
};
