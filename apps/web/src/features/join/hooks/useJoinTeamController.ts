import { useActionState } from 'react';
import type { JoinTeamState } from '../domain/join.ts';
import { joinTeam } from '../services/joinTeam.ts';

const initial: JoinTeamState = { error: null };

/** "Join the team": the posted action, its last refusal, and whether it is running. A success redirects to the console. */
export function useJoinTeamController() {
  const [state, action, pending] = useActionState(joinTeam, initial);
  return { state, action, pending };
}
