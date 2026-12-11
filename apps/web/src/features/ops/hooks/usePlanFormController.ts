import { useState } from 'react';
import {
  checkForm,
  planFeaturesOf,
  type Feature,
  emptyForm,
  fieldOf,
  type FormErrors,
  type PlanAudience,
  type PlanErrorCode,
  type PlanFields,
  type PlanFormValues,
  type PlanFormView,
} from '../domain/plans.ts';
import { createPlan } from '../services/plans.ts';
import { usePlanText } from './usePlanText.ts';

// The form sends each value in the kind of the type it knows, so these refusals mean the master's type has changed.
const TYPE_CHANGED = new Set<PlanErrorCode>(['feature_choice', 'feature_choice_addon', 'feature_not_a_number']);

const omit = (record: Record<string, PlanErrorCode>, key: string) =>
  Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));

/**
 * "Create a plan" (AIV-P5-027): edit, preview the card buyers see, then save as a draft. Nothing is sent until "Save as
 * draft"; a refusal shows beside its field and nothing is saved.
 */
export function usePlanFormController(master: Feature[]): PlanFormView {
  const [values, setValues] = useState<PlanFormValues>(emptyForm('workspace', master));
  const [errors, setErrors] = useState<FormErrors>({});
  const [step, setStep] = useState<PlanFormView['step']>('edit');
  const [preview, setPreview] = useState<PlanFields | null>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<PlanFormView['failure']>(null);
  const text = usePlanText();
  // The preview is of what was typed: changing anything closes it, so a stale card is never the one saved.
  const closePreview = () => setStep((current) => (current === 'preview' ? 'edit' : current));
  const setFeature = (key: string, change: (current: PlanFormValues) => PlanFormValues) => {
    setValues(change);
    setErrors(({ features, ...rest }) => (features ? { ...rest, features: omit(features, key) } : rest));
    closePreview();
  };
  return {
    text,
    features: planFeaturesOf(master),
    masterCount: master.length,
    onFeatureChange: (key, value) => setFeature(key, (c) => ({ ...c, features: { ...c.features, [key]: value } })),
    onAddonPriceChange: (key, value) =>
      setFeature(key, (c) => ({ ...c, addonPrices: { ...c.addonPrices, [key]: value } })),
    values,
    onChange: (field, value) => {
      setValues((current) => ({ ...current, [field]: value }));
      setErrors(({ [field]: _cleared, ...rest }) => rest);
      closePreview();
    },
    // The other audience has other fields and other period choices: start it fresh, keeping what both share.
    onAudienceChange: (audience: PlanAudience) => {
      setValues((current) => ({
        ...emptyForm(audience, master),
        name: current.name,
        description: current.description,
        price: current.price,
        visibility: current.visibility,
      }));
      setErrors({});
      // The card on screen is of the other audience's plan: close it, as changing any field does.
      closePreview();
    },
    errors,
    step,
    preview,
    onPreview: () => {
      const checked = checkForm(values, master);
      if ('errors' in checked) {
        setErrors(checked.errors);
        return;
      }
      setErrors({});
      setFailure(null);
      setPreview(checked.fields);
      setStep('preview');
    },
    onBack: () => setStep('edit'),
    onSave: async () => {
      // What is saved is the plan the operator was shown, as checked, never a fresh read of the fields.
      if (!preview) return;
      setSaving(true);
      setFailure(null);
      try {
        const result = await createPlan(preview);
        if (result.ok) {
          setStep('saved');
          return;
        }
        const field = fieldOf(result.error);
        if (result.featureKey) {
          const key = result.featureKey;
          // A value of the wrong kind for a listed feature means its type changed under the form, as a missing one does.
          if (!TYPE_CHANGED.has(result.error) && planFeaturesOf(master).some((feature) => feature.key === key)) {
            setErrors({ features: { [key]: result.error } });
            setStep('edit');
          } else setFailure('master_changed'); // not a feature of this form: the master changed while it was open
        } else if (field) {
          setErrors({ [field]: result.error });
          setStep('edit');
        } else setFailure(result.error);
      } catch {
        // A 403, a network failure or anything unexpected: nothing was saved, and the card says so (never the message).
        setFailure('failed');
      } finally {
        setSaving(false);
      }
    },
    saving,
    failure,
  };
}
