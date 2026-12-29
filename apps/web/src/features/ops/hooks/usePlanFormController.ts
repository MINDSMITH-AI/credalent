import { useState } from 'react';
import { usePending } from '@/features/pending';
import {
  checkForm,
  planChanges,
  planFeaturesOf,
  type Feature,
  emptyForm,
  fieldOf,
  formValuesOf,
  reasonReady,
  type FormErrors,
  type Plan,
  type PlanAudience,
  type PlanChange,
  type PlanErrorCode,
  type PlanFields,
  type PlanFormValues,
  type PlanFormView,
} from '../domain/plans.ts';
import { createPlan, editPlan } from '../services/plans.ts';
import { useFocusInvalid } from './useFocusInvalid.ts';
import { usePlanText } from './usePlanText.ts';

// The form sends each value in the kind of the type it knows, so these refusals mean the master's type has changed.
const TYPE_CHANGED = new Set<PlanErrorCode>(['feature_choice', 'feature_choice_addon', 'feature_not_a_number']);

const omit = (record: Record<string, PlanErrorCode>, key: string) =>
  Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));

/**
 * "Create a plan" (AIV-P5-027) and, with a `draft`, its edit (AIV-P5-077): edit, preview the card buyers see, then save.
 * Nothing is sent until Save; a refusal shows beside its field and nothing is saved.
 */
export function usePlanFormController(master: Feature[], draft?: Plan): PlanFormView {
  const [values, setValues] = useState<PlanFormValues>(() =>
    draft ? formValuesOf(draft, master) : emptyForm('workspace', master),
  );
  // The draft as the form opened it: what the edit is compared with and the version it names.
  const [opened] = useState(draft);
  const [changes, setChanges] = useState<PlanChange[] | null>(null);
  const [errors, setErrors] = useState<FormErrors>({});
  const [step, setStep] = useState<PlanFormView['step']>('edit');
  const [preview, setPreview] = useState<PlanFields | null>(null);
  const [saving, run] = usePending();
  const [failure, setFailure] = useState<PlanFormView['failure']>(null);
  const text = usePlanText();
  const { formRef, focusInvalid } = useFocusInvalid();
  // The preview is of what was typed: changing anything closes it, so a stale card is never the one saved.
  const closePreview = () => setStep((current) => (current === 'preview' ? 'edit' : current));
  const setFeature = (key: string, change: (current: PlanFormValues) => PlanFormValues) => {
    setValues(change);
    setErrors(({ features, ...rest }) => (features ? { ...rest, features: omit(features, key) } : rest));
    closePreview();
  };
  return {
    text,
    formRef,
    editing: opened ? { name: opened.name } : null,
    changes: changes?.map((change) => text.change(change, master)) ?? null,
    features: planFeaturesOf(master),
    masterCount: master.length,
    onFeatureChange: (key, value) => setFeature(key, (c) => ({ ...c, features: { ...c.features, [key]: value } })),
    onAddonPriceChange: (key, value) =>
      setFeature(key, (c) => ({ ...c, addonPrices: { ...c.addonPrices, [key]: value } })),
    onOverageChange: (key, price) =>
      setFeature(key, ({ overagePrices: { [key]: _off, ...rest }, ...c }) => ({
        ...c,
        overagePrices: price === null ? rest : { ...rest, [key]: price },
      })),
    values,
    onChange: (field, value) => {
      setValues((current) => ({
        ...current,
        [field]: value,
        // A free plan is itself the trial: "None" is not one of its choices.
        ...(field === 'pricing' && value === 'free_trial' && current.trial === '0' ? { trial: '14' } : {}),
      }));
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
      const unexplained = !!opened && !reasonReady(values.reason);
      if ('errors' in checked || unexplained) {
        setErrors({
          ...('errors' in checked ? checked.errors : {}),
          ...(unexplained ? { reason: 'reason_required' } : {}),
        });
        focusInvalid();
        return;
      }
      setChanges(opened ? planChanges(opened, checked.fields) : null);
      setErrors({});
      setFailure(null);
      setPreview(checked.fields);
      setStep('preview');
    },
    onBack: () => setStep('edit'),
    onSave: async () => {
      // What is saved is the plan the operator was shown, as checked, never a fresh read of the fields.
      if (!preview) return;
      await run(async () => {
        setFailure(null);
        try {
          const result = opened
            ? await editPlan({
                planId: opened.id,
                expectedUpdatedAt: opened.updatedAt,
                fields: preview,
                reason: values.reason,
              })
            : await createPlan(preview);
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
              focusInvalid();
            } else setFailure('master_changed'); // not a feature of this form: the master changed while it was open
          } else if (field) {
            setErrors({ [field]: result.error });
            setStep('edit');
            focusInvalid();
          } else setFailure(result.error);
        } catch {
          // A 403, a network failure or anything unexpected: nothing was saved, and the card says so (never the message).
          setFailure('failed');
        }
      });
    },
    saving,
    failure,
  };
}
