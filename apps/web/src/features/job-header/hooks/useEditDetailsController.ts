import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { usePending } from '@/features/pending';
import { saveFailure } from '@/features/shell/domain/saveFailure.ts';
import { editDetailsSchema, type DetailsValues, type EditDetailsView } from '../domain/editDetails.ts';
import * as actions from '../services/editDetails.ts';

/**
 * "Edit job details" in the job header (AIV-P1-207): the form opens prefilled with the job's fields; "Save details"
 * checks the title, then saves. A failed save keeps what was typed. Opening it again starts from the saved fields.
 */
export function useEditDetailsController(
  jobId: string,
  saved: DetailsValues,
  services: Pick<typeof actions, 'editJobDetails'> = actions,
): EditDetailsView {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState(saved);
  const [titleError, setTitleError] = useState(false);
  const [pending, run] = usePending();
  const [failed, setFailed] = useState<EditDetailsView['failed']>(null);

  return {
    open,
    onOpenChange(next) {
      setOpen(next);
      if (next) setValues(saved);
      setTitleError(false);
      setFailed(null);
    },
    values,
    // A new track starts with no level: a level of the other track is never kept (AIV-P1-556).
    onChange: (field, value) =>
      setValues((now) => ({ ...now, [field]: value, ...(field === 'seniorityTrack' && { seniorityLevel: '' }) })),
    titleError,
    pending,
    failed,
    async onSave() {
      if (!editDetailsSchema.shape.title.safeParse(values.title).success) {
        setTitleError(true);
        return;
      }
      setTitleError(false);
      setFailed(null);
      await run(async () => {
        let result;
        try {
          result = await services.editJobDetails({ jobId, ...values });
        } catch (error) {
          // A refused save (the job is no longer theirs) says so; anything else is a plain failure. The edits stay.
          return setFailed(saveFailure(error) === 'saveForbidden' ? 'saveForbidden' : 'failed');
        }
        if (!result.ok) return setFailed(result.error === 'invalid' ? 'failed' : result.error);
        setOpen(false);
        router.refresh();
      });
    },
  };
}
