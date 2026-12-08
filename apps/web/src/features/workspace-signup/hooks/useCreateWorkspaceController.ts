import { useActionState, useState, type FormEvent } from 'react';
import { HIRING_FOCUS_OTHER_MAX, initialCreateWorkspaceState } from '../domain/signup.ts';
import { createWorkspace } from '../services/createWorkspace.ts';

/**
 * The create-workspace form: the posted action, its last result (error and typed values) and whether it is running.
 * `company` pre-fills the field once, from the sign-in email's domain (AIV-P1-165).
 */
export function useCreateWorkspaceController(company = '') {
  const [state, action, pending] = useActionState(createWorkspace, {
    ...initialCreateWorkspaceState,
    values: { company, hiringFocus: '' },
  });
  // Held here, not in the form's fields, so a failed submit (which remounts the form) keeps the choice and the text.
  const [focus, setFocus] = useState('');
  const [other, setOther] = useState('');
  const otherTooLong = other.trim().length > HIRING_FOCUS_OTHER_MAX;
  // Too long: stay on the form with the error; nothing is sent (the server checks again).
  const onSubmit = (event: FormEvent) => {
    if (focus === 'other' && otherTooLong) event.preventDefault();
  };
  return { state, action, pending, focus, setFocus, other, setOther, otherTooLong, onSubmit };
}
