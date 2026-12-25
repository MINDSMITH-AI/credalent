import { useState } from 'react';
import { usePending } from '@/features/pending';
import { displayNameInput, type ProfileView } from '../domain/profile.ts';
import * as actions from '../services/saveDisplayName.ts';

/** The name field (AIV-P1-382): Save writes only a valid name; a failed save keeps what was typed so it can be tried again. */
export function useProfileController(initial: string, services = actions): ProfileView {
  const [saved, setSaved] = useState(initial);
  const [value, setValue] = useState(initial);
  const [invalid, setInvalid] = useState(false);
  const [pending, run] = usePending();
  const [failed, setFailed] = useState(false);
  const [done, setDone] = useState(false);

  return {
    saved,
    value,
    onChange(next) {
      setValue(next);
      setInvalid(false);
      setDone(false);
    },
    onBlur() {
      if (value.trim() === '') setInvalid(true);
    },
    invalid,
    pending,
    failed,
    done,
    async onSubmit() {
      if (!displayNameInput.safeParse({ displayName: value }).success) {
        setInvalid(true);
        return;
      }
      await run(async () => {
        setFailed(false);
        try {
          const name = await services.saveDisplayName({ displayName: value });
          setSaved(name);
          setValue(name);
          setDone(true);
        } catch {
          setFailed(true);
        }
      });
    },
  };
}
