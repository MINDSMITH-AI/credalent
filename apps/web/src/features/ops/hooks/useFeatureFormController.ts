import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  checkForm,
  EMPTY_FORM,
  fieldOf,
  formOf,
  routesOf,
  type Feature,
  type FeatureErrorCode,
  type FeatureFormView,
  type FormErrors,
} from '../domain/featureMaster.ts';
import { reasonReady } from '../domain/workspaces.ts';
import { addFeature, editFeature } from '../services/featureMaster.ts';

/**
 * "Add a feature" (no `feature`) or "Edit" one (AIV-P5-039). Nothing is sent until Confirm, with a reason; a refusal
 * (an invalid field, a key already in the master) shows beside its field and the card stays open with nothing saved.
 */
export function useFeatureFormController(feature?: Feature): FeatureFormView {
  const router = useRouter();
  const mode = feature ? 'edit' : 'add';
  const start = feature ? formOf(feature) : EMPTY_FORM;
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState(start);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [failure, setFailure] = useState<FeatureErrorCode | null>(null);
  const [done, setDone] = useState<string | null>(null);
  return {
    mode,
    name: feature?.label ?? '',
    open,
    onOpenChange: (next) => {
      setOpen(next);
      if (next) {
        setValues(feature ? formOf(feature) : EMPTY_FORM);
        setReason('');
        setErrors({});
        setFailure(null);
      }
    },
    values,
    onChange: (field, value) => {
      setValues((current) => ({ ...current, [field]: value }));
      setErrors(({ [field]: _cleared, ...rest }) => rest);
    },
    errors,
    failure,
    reason,
    onReasonChange: setReason,
    canConfirm: reasonReady(reason),
    onConfirm: async () => {
      const invalid = checkForm(values, mode);
      setErrors(invalid);
      setFailure(null);
      if (Object.keys(invalid).length > 0 || !values.group || !values.type) return false;
      const fields = {
        label: values.label,
        group: values.group,
        type: values.type,
        routes: routesOf(values.routes),
        reason,
      };
      const result = feature
        ? await editFeature({ key: feature.key, ...fields })
        : await addFeature({ key: values.key.trim(), ...fields });
      if (!result.ok) {
        const field = fieldOf(result.error);
        if (field) {
          setErrors({ [field]: result.error });
          return false;
        }
        // A refusal about the whole change (no reason, nothing changed, the feature is gone): the card's failure line
        // names it, which it only shows when this rejects.
        setFailure(result.error);
        throw new Error(result.error);
      }
      setOpen(false);
      setDone(values.label.trim());
      router.refresh();
      return true;
    },
    done,
  };
}
