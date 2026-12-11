import { useState } from 'react';
import {
  checkForm,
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

/**
 * "Create a plan" (AIV-P5-027): edit, preview the card buyers see, then save as a draft. Nothing is sent until "Save as
 * draft"; a refusal shows beside its field and nothing is saved.
 */
export function usePlanFormController(): PlanFormView {
  const [values, setValues] = useState<PlanFormValues>(emptyForm('workspace'));
  const [errors, setErrors] = useState<FormErrors>({});
  const [step, setStep] = useState<PlanFormView['step']>('edit');
  const [preview, setPreview] = useState<PlanFields | null>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<PlanErrorCode | 'failed' | null>(null);
  const text = usePlanText();
  return {
    text,
    values,
    onChange: (field, value) => {
      setValues((current) => ({ ...current, [field]: value }));
      setErrors(({ [field]: _cleared, ...rest }) => rest);
      // The preview is of what was typed: changing a field closes it, so a stale card is never the one saved.
      setStep((current) => (current === 'preview' ? 'edit' : current));
    },
    // The other audience has other fields and other period choices: start it fresh, keeping what both share.
    onAudienceChange: (audience: PlanAudience) => {
      setValues((current) => ({
        ...emptyForm(audience),
        name: current.name,
        description: current.description,
        price: current.price,
        visibility: current.visibility,
      }));
      setErrors({});
      // The card on screen is of the other audience's plan: close it, as changing any field does.
      setStep((current) => (current === 'preview' ? 'edit' : current));
    },
    errors,
    step,
    preview,
    onPreview: () => {
      const checked = checkForm(values);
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
        if (field) {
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
