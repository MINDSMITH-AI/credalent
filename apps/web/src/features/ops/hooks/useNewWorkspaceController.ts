import { useState } from 'react';
import { usePending } from '@/features/pending';
import { newWorkspaceErrors, type NewWorkspaceErrors, type NewWorkspaceView } from '../domain/newWorkspace.ts';
import { createNewWorkspace, previewNewWorkspace } from '../services/createWorkspace.ts';

const empty = { name: '', type: 'in_house' as NewWorkspaceView['type'], adminEmail: '' };

/** "Create workspace" (AIV-P5-056): the fields, their preview, then the create. Editing goes back before anything. */
export function useNewWorkspaceController(): NewWorkspaceView {
  const [open, setOpen] = useState(false);
  const [fields, setFields] = useState(empty);
  const [errors, setErrors] = useState<NewWorkspaceErrors>({});
  // Set once previewed: the request's key, kept until the fields are edited again.
  const [requestKey, setRequestKey] = useState<string | null>(null);
  const [checking, check] = usePending();
  const [done, setDone] = useState<NewWorkspaceView['done']>(null);
  const edit = (change: Partial<typeof empty>) => {
    setFields((current) => ({ ...current, ...change }));
    setErrors({});
  };

  const preview = async () => {
    const request = { ...fields, requestKey: crypto.randomUUID() };
    const invalid = newWorkspaceErrors(request);
    setErrors(invalid);
    if (Object.keys(invalid).length > 0) return;
    if ((await previewNewWorkspace(request)).taken) setErrors({ name: 'taken' });
    else setRequestKey(request.requestKey);
  };

  return {
    open,
    onOpenChange: (next) => {
      setOpen(next);
      if (!next) return;
      setFields(empty);
      setErrors({});
      setRequestKey(null);
      setDone(null);
    },
    ...fields,
    onNameChange: (name) => edit({ name }),
    onTypeChange: (type) => edit({ type }),
    onAdminEmailChange: (adminEmail) => edit({ adminEmail }),
    errors,
    checking,
    previewing: requestKey !== null,
    onBack: () => setRequestKey(null),
    onConfirm: async () => {
      if (!requestKey) {
        // The card sends one call at a time, so this needs no pending flag of its own.
        await check(preview);
        return false;
      }
      const result = await createNewWorkspace({ ...fields, requestKey });
      if (!result.ok) {
        setRequestKey(null);
        setErrors({ name: result.error });
        return false;
      }
      setDone({ name: fields.name.trim(), link: result.link, emailed: result.emailed });
      setOpen(false);
    },
    done,
  };
}
