'use client';

import { buttonClassName } from '@credalent/ui';
import { useJoinTeamController } from '@/features/join/hooks/useJoinTeamController.ts';
import type { JoinTeamState } from '@/features/join/domain/join.ts';

/** The one button of an operator invitation: it posts the link's token; the server takes the rest from the session. */
export function JoinTeam({
  token,
  label,
  errors,
}: {
  token: string;
  label: string;
  errors: Record<NonNullable<JoinTeamState['error']>, string>;
}) {
  const { state, action, pending } = useJoinTeamController();
  return (
    <form action={action} className="flex flex-col items-center gap-3">
      <input type="hidden" name="token" value={token} />
      {state.error && (
        <p role="alert" className="text-body text-err-text">
          {errors[state.error]}
        </p>
      )}
      {/* The sign-in pages' 52 px button, as the page's other actions are (page.tsx). */}
      <button type="submit" className={buttonClassName('primary', 'large')} disabled={pending}>
        {label}
      </button>
    </form>
  );
}
