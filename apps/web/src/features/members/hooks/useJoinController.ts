import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { AddRole } from '../domain/addPeople.ts';
import type { JoinFacts, JoinResult, JoinRow, JoinView } from '../domain/join.ts';
import { JOB_SCOPED, placeFor, TEAM_PAGE_SIZE, type Places } from '../domain/members.ts';
import { answerJoin, switchJoin } from '../services/joinRequests.ts';

/**
 * "Let colleagues join by themselves" (AIV-P2-218): turning it on or off, and each request's answer. "Yes" opens the
 * preview, where the role and jobs are chosen; the server is the control and the action reads the page again.
 */
export function useJoinController(facts: JoinFacts, places: Places | null): JoinView {
  const [turningOff, setTurningOff] = useState(false);
  const [adding, setAdding] = useState<JoinRow | null>(null);
  const [role, setRole] = useState<AddRole>('recruiter');
  const [access, setAccess] = useState<{ jobIds: string[]; clientIds: string[] }>({ jobIds: [], clientIds: [] });
  const [page, setPage] = useState(0);
  const [error, setError] = useState<JoinView['error']>(null);
  const [said, setSaid] = useState<JoinView['said']>(null);
  const [pending, run] = usePending();
  const scoped = JOB_SCOPED.includes(role);
  const pages = Math.max(1, Math.ceil(facts.requests.length / TEAM_PAGE_SIZE));
  const current = Math.min(page, pages - 1);

  type What = NonNullable<JoinView['said']>['what'];
  /** One change at a time: true once it is stored; otherwise `error` says why nothing changed. */
  const send = async (what: What, person: string, change: () => Promise<JoinResult>) => {
    setError(null);
    // A lost connection rejects: it reads as any other failure, and the buttons are ready again.
    const result = await run(() => change().catch((): JoinResult => ({ ok: false, error: 'failed' })));
    if (!result) return false;
    if (!result.ok) {
      setError(result.feature ? 'limit' : result.error);
      return false;
    }
    setSaid((last) => ({ what, person, at: (last?.at ?? 0) + 1 }));
    return true;
  };

  return {
    facts,
    pending,
    onTurnOn: () => void send('on', '', () => switchJoin({ on: true })),
    turningOff,
    onTurningOff: (open) => {
      setError(null);
      setTurningOff(open);
    },
    onConfirmOff: async () => {
      const done = await send('off', '', () => switchJoin({ on: false }));
      if (done) setTurningOff(false);
      return done;
    },
    rows: facts.requests.slice(current * TEAM_PAGE_SIZE, (current + 1) * TEAM_PAGE_SIZE),
    page: current,
    pages,
    onPage: setPage,
    adding,
    onAdd: (row) => {
      setError(null);
      setRole('recruiter');
      setAccess({ jobIds: [], clientIds: [] });
      setAdding(row);
    },
    role,
    onRole: (next) => {
      setError(null);
      setRole(next);
      // The picker leaves the preview with a role that sees every job, so its ticks go with it.
      if (!JOB_SCOPED.includes(next)) setAccess({ jobIds: [], clientIds: [] });
    },
    scoped,
    onAccess: (jobIds, clientIds) => {
      setError(null);
      setAccess({ jobIds, clientIds });
    },
    place: places && placeFor(role, places),
    onConfirmAdd: async () => {
      if (!adding) return false;
      if (scoped && access.jobIds.length + access.clientIds.length === 0) {
        setError('jobsRequired');
        return false;
      }
      const done = await send('added', adding.label, () =>
        answerJoin({ answer: 'yes', requestId: adding.id, role, ...access }),
      );
      if (done) setAdding(null);
      return done;
    },
    onNo: (row) => void send('declined', row.label, () => answerJoin({ answer: 'no', requestId: row.id })),
    error,
    said,
  };
}
