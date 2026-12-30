import { useState } from 'react';
import type { EmailPreviewState } from '@/features/decision-pack/domain/emailPreview.ts';
import { usePending } from '@/features/pending';
import {
  ADD_MAX,
  ADD_ROLES,
  addressProblems,
  LEADER_ROLES,
  parseAddresses,
  placesAfter,
  type AddPeopleInput,
  type AddPeopleView,
  type AddRole,
  type GroupChoice,
} from '../domain/addPeople.ts';
import { JOB_SCOPED, type Option, type Places } from '../domain/members.ts';
import { addPeople, previewInvitationEmail } from '../services/memberActions.ts';
import { useCopyLink } from './useCopyLink.ts';

type Options = {
  /** The addresses of the active members; the server checks again. */
  onTeam: readonly string[];
  places: Places | null;
  jobs: Option[];
  clients: Option[] | null;
  groups: GroupChoice[];
  /** A group's leader, not an admin: whoever they add joins one of `groups`. */
  leads: boolean;
  /** The group the page was opened for ("Invite someone new" on its card). */
  groupId?: string | undefined;
  /** Off, no email leaves: there is no email to preview, and each link is shown once to copy. */
  outbound: boolean;
};

/**
 * "Add people" (AIV-P2-209): the typed addresses, the role, the jobs and the words; what is wrong with them; the
 * preview with the email; and what sending answered. Nothing is sent until the preview is confirmed, and the server
 * validates everything again. The request key is made when the form opens and again on every change of it, so a send
 * that reaches the server twice makes one invitation each, and a changed form is never answered as the first send's
 * replay; "Add more people" starts a new one.
 */
export function useAddPeopleController({
  onTeam,
  places,
  outbound,
  jobs,
  clients,
  groups,
  leads,
  groupId: opened,
}: Options): AddPeopleView {
  const [emails, setEmails] = useState('');
  const [role, setRole] = useState<AddRole>('recruiter');
  const [access, setAccess] = useState<{ jobIds: string[]; clientIds: string[] }>({ jobIds: [], clientIds: [] });
  const [groupId, setGroupId] = useState(
    () => (groups.find((g) => g.value === opened) ?? (leads ? groups[0] : undefined))?.value ?? null,
  );
  const [words, setWords] = useState('');
  const [checked, setChecked] = useState(false);
  const [tried, setTried] = useState(false);
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const [previewOpen, setPreviewOpen] = useState(false);
  const [email, setEmail] = useState<EmailPreviewState>({ status: 'off' });
  const [emailFailed, setEmailFailed] = useState(false);
  // The addresses the server found in the team since the page loaded.
  const [joined, setJoined] = useState<string[]>([]);
  const [error, setError] = useState<AddPeopleView['error']>(null);
  const [result, setResult] = useState<AddPeopleView['result']>(null);
  const [, run] = usePending();
  const link = useCopyLink();

  const typed = parseAddresses(emails);
  const problems = addressProblems(typed, new Set([...onTeam, ...joined]));
  // What would be sent once the rest is removed: a repeated address counts once, a refused one not at all.
  const addresses = [...new Set(typed)].filter((a) => !problems.some((p) => p.address === a && p.problem !== 'twice'));
  const scoped = JOB_SCOPED.includes(role);
  // An admin gives a hiring owner or interviewer their jobs, not a group; whoever a leader adds is always in theirs.
  const group = role === 'recruiter' || leads ? (groups.find((g) => g.value === groupId) ?? null) : null;
  const jobsMissing = scoped && access.jobIds.length + access.clientIds.length === 0;
  const place = places ? placesAfter(role, addresses.length, places) : null;
  const full = !!place && !place.free && place.full;
  const canSend = addresses.length > 0 && addresses.length <= ADD_MAX && problems.length === 0 && !jobsMissing && !full;
  const input: AddPeopleInput = {
    emails: addresses,
    role,
    jobIds: scoped ? access.jobIds : [],
    clientIds: scoped ? access.clientIds : [],
    groupId: group?.value ?? null,
    words: words.trim(),
    requestKey,
  };
  const edited = () => setError(null);
  // SAFETY: what is sent changed, so it is a new send: the key of a send whose answer was lost must not answer it.
  const changed = () => {
    edited();
    setRequestKey(crypto.randomUUID());
  };

  return {
    emails,
    onEmails: (value) => {
      setEmails(value);
      changed();
    },
    onBlur: () => setChecked(true),
    addresses,
    problems: checked ? problems : [],
    refused: problems.length > 0,
    role,
    onRole: (next) => {
      setRole(next);
      // The picker leaves the page with a role that sees every job, so its ticks go with it.
      if (!JOB_SCOPED.includes(next)) setAccess({ jobIds: [], clientIds: [] });
      changed();
    },
    roles: leads ? LEADER_ROLES : ADD_ROLES,
    leads,
    groups,
    group,
    onGroup: (next) => {
      setGroupId(next);
      // Another group holds other jobs.
      if (leads) setAccess({ jobIds: [], clientIds: [] });
      changed();
    },
    jobs: leads ? (group?.jobs ?? []) : jobs,
    clients: leads ? (group?.clients ?? null) : clients,
    scoped,
    access,
    onAccess: (jobIds, clientIds) => {
      setAccess({ jobIds, clientIds });
      changed();
    },
    jobsMissing: tried && jobsMissing,
    words,
    onWords: (value) => {
      setWords(value);
      changed();
    },
    place,
    canSend,
    previewOpen,
    onPreview: () => {
      setChecked(true);
      setTried(true);
      edited();
      if (!canSend) return;
      setPreviewOpen(true);
      if (!outbound) return;
      setEmail({ status: 'loading' });
      setEmailFailed(false);
      const shown = (rendered: Awaited<ReturnType<typeof previewInvitationEmail>>) => {
        setEmail(rendered ? { status: 'ready', email: rendered } : { status: 'off' });
        setEmailFailed(!rendered);
      };
      void previewInvitationEmail(input).then(shown, () => shown(null));
    },
    onClosePreview: () => setPreviewOpen(false),
    email,
    emailFailed,
    onConfirm: async () => {
      edited();
      // A second press while the first is still sent is ignored; the server's request key covers a repeat that gets through.
      const sent = await run(() => addPeople(input));
      if (!sent) return false;
      if (!sent.ok) {
        setJoined(sent.onTeam ?? []);
        setError(sent.feature ? 'places' : sent.error);
        // Someone joined meanwhile: the preview closes on the field, which now names them.
        if (sent.onTeam) setPreviewOpen(false);
        return false;
      }
      setResult(sent);
      setPreviewOpen(false);
      return true;
    },
    error,
    result,
    onAddMore: () => {
      setResult(null);
      setEmails('');
      setAccess({ jobIds: [], clientIds: [] });
      setChecked(false);
      setTried(false);
      setRequestKey(crypto.randomUUID());
    },
    link,
  };
}
