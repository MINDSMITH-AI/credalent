import { useState } from 'react';
import {
  checkForm,
  emptyForm,
  fieldsOf,
  fieldOf,
  type FormErrors,
  type PlanAudience,
  type PlanErrorCode,
  type PlanFields,
  type PlanFormValues,
  type PlanFormView,
} from '../domain/plans.ts';
import { createPlan } from '../services/plans.ts';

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
  const [failure, setFailure] = useState<PlanErrorCode | null>(null);
  return {
    values,
    onChange: (field, value) => {
      setValues((current) => ({ ...current, [field]: value }));
      setErrors(({ [field]: _cleared, ...rest }) => rest);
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
      setSaving(true);
      setFailure(null);
      try {
        const result = await createPlan(fieldsOf(values));
        if (result.ok) {
          setStep('saved');
          return;
        }
        const field = fieldOf(result.error);
        if (field) {
          setErrors({ [field]: result.error });
          setStep('edit');
        } else setFailure(result.error);
      } finally {
        setSaving(false);
      }
    },
    saving,
    failure,
  };
}
