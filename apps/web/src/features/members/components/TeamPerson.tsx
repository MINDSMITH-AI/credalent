'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { Button, Card, Chip, Field, Note, PreviewConfirmCard, Select, SuccessBanner } from '@credalent/ui';
import { Check, CirclePause } from 'lucide-react';
import type { FormEvent } from 'react';
import type { When } from '../domain/members.ts';
import { JOB_SCOPED, possessive } from '../domain/members.ts';
import { rolePreview, type PersonFacts, type PersonView, type WorkGroup } from '../domain/person.ts';
import { RoleCards, RoleLists } from './AddPeopleParts.tsx';
import { JobPicker } from './JobPicker.tsx';
import { ChoiceLines, RecruiterJobs } from './RecruiterJobs.tsx';

/** Whose page offers no change, and which line says why; the server refuses them too. */
const lockedAs = ({ self, role }: PersonFacts) => (self ? 'you' : role === 'owner' ? 'owner' : null);

/*
 * One person in your team, from docs/01-design/artboards/R-TeamPerson.dc.html (11.4, AIV-P2-212, AIV-P2-213). Deviations:
 * - Someone paused, whom the artboard does not draw, reads "Paused", and "Resume access" takes the place of "Pause
 *   access".
 * - "Signed in on" lists no device and no city: the app stores neither (ADR-029 Consequences). The card keeps "Sign out
 *   everywhere" and says that it ends their sessions in every workspace.
 * - "Her jobs" is, for a hiring owner or interviewer, the shared job picker with its own Save; for a recruiter in a
 *   group, the drawn table with "Not on it, Can look, Works on it" and one Save for all of it (AIV-P2-216), 10 jobs a
 *   page, as wide as the page so a row stays one line. A recruiter in no group sees every job, so has no such card: the choice would do nothing (ADR-029 point 11).
 * - "Save the change", "Save jobs", "Pause access", "Sign out everywhere" and "Remove from team" each open the shared preview card first;
 *   the artboard saves from the note and opens the hand-over in place.
 * - The hand-over has one choice for each kind of work, as drawn, or one for each item where nobody may hold them all. It
 *   also lists open support requests, which the artboard does not draw. "2 interviews", not "2 interviews next week":
 *   interviews with no time yet are handed over too.
 * - "They", never "she": a person's pronoun is not stored. "Evidence requests", not "requests for proof" (DESIGN.md).
 * - "Lately" shows what they did and when, with the zone, not the candidate's name ("Asked Omar Haddad for proof"): the
 *   log holds ids. No "See all in the audit log": the recruiter app has no audit log page to open.
 * - The owner's page and one's own offer no change, with a line saying why; the server refuses them too.
 * - A hiring owner's line reads "They will only see the jobs they are given.", not that they decide on them: that role
 *   cannot record a decision (AIV-P1-778).
 */
export function TeamPerson({ view }: { view: PersonView }) {
  const t = useTranslations('members');
  const tp = useTranslations('members.person');
  const { person, role } = view;
  const locked = lockedAs(person);
  const change = role && role !== person.role ? rolePreview(person.role, role) : null;
  const saveJobs = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const chosen = (name: string) => form.getAll(name).map(String);
    const names = [
      ...(person.clients ?? [])
        .filter((c) => chosen('clientIds').includes(c.value))
        .map((c) => t('picker.allOfClient', { client: possessive(c.label) })),
      ...person.jobs.filter((j) => chosen('jobIds').includes(j.value)).map((j) => j.label),
    ];
    view.onOpen({ kind: 'jobs', form, names });
  };
  return (
    <div className="flex flex-col gap-4">
      <SuccessBanner>{view.done && tp(`done.${view.done}`, { person: person.label })}</SuccessBanner>
      {locked && <Note>{tp(`locked.${locked}`)}</Note>}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-6">
          <Card contentClassName="flex flex-col gap-4">
            {locked || !role ? (
              <>
                <h2 className="text-card font-bold text-text">{tp('role')}</h2>
                <p className="text-body text-text">{t(`roles.${person.role}`)}</p>
              </>
            ) : (
              <RoleCards legend={tp('role')} value={role} onChange={view.onRole} />
            )}
            {change && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-body text-text">
                  <strong>{tp('fromTo', { from: t(`roles.${person.role}`), to: t(`roles.${change.will}`) })}</strong>{' '}
                  <RoleChange change={change} />
                </p>
                <Button variant="primary" onClick={() => view.onOpen({ kind: 'role' })}>
                  {tp('save')}
                </Button>
              </div>
            )}
          </Card>
          {!locked && JOB_SCOPED.includes(person.role) && (
            <Card title={tp('jobs')} level={2}>
              {/* Keyed by what is stored, so the ticks follow it after a save. */}
              <form
                key={[...person.jobIds, ...person.clientIds].join()}
                onSubmit={saveJobs}
                className="flex flex-col gap-4"
              >
                <input type="hidden" name="intent" value="jobs" />
                <input type="hidden" name="userId" value={person.id} />
                <JobPicker
                  jobs={person.jobs}
                  clients={person.clients}
                  defaultJobIds={person.jobIds}
                  defaultClientIds={person.clientIds}
                />
                <Button type="submit" className="self-start">
                  {tp('saveJobs')}
                </Button>
              </form>
            </Card>
          )}
          {!locked && (
            <Card contentClassName="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-card font-bold text-text">{tp('leaves', { person: person.label })}</h2>
                <p className="text-meta text-text-2">{tp('leavesLine')}</p>
              </div>
              <Button onClick={() => view.onOpen({ kind: 'remove' })}>{tp('remove')}</Button>
            </Card>
          )}
        </div>
        <div className="flex flex-col gap-6">
          {role && <RoleLists role={role} />}
          {!locked && (
            <Card contentClassName="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-card font-bold text-text">{tp('sessions')}</h2>
                <p className="text-meta text-text-2">{tp('sessionsLine')}</p>
              </div>
              <Button onClick={() => view.onOpen({ kind: 'signOut' })}>{tp('signOut')}</Button>
            </Card>
          )}
          <Lately lately={person.lately} />
        </div>
      </div>
      {!locked && person.inGroups && <RecruiterJobs view={view} inGroups={person.inGroups} />}
      <PersonPreview view={view} />
    </div>
  );
}

const noop = () => {};

/** What a pause leaves as it is and what it stops: a place and a connection only where their role may have one. */
function PauseKeeps({ person }: Pick<PersonView, 'person'>) {
  const tp = useTranslations('members.person');
  const held = (['job', 'interview'] as const).flatMap((kind) => {
    const count = person.work.filter((group) => group.kind === kind).flatMap(({ items }) => items).length;
    return count > 0 ? [tp(`work.${kind}`, { count })] : [];
  });
  return (
    <p className="text-text">
      {[
        !JOB_SCOPED.includes(person.role) && tp('placeKept'),
        tp('otherWorkspaces'),
        !JOB_SCOPED.includes(person.role) && tp('assistantStops'),
        person.askedToOwn && tp('handOverEnds'),
        held.length > 0 && tp('pauseHolds', { work: held.join(', ') }),
      ]
        .filter(Boolean)
        .join(' ')}
    </p>
  );
}

/** "They will only see their interviews. Their place becomes free." */
function RoleChange({ change }: { change: ReturnType<typeof rolePreview> }) {
  const tp = useTranslations('members.person');
  return [
    tp(`will.${change.will}`),
    change.place && tp(`place.${change.place}`),
    // The same roles use no place and connect no assistant (ADR-029 points 9 and 12).
    change.place === 'free' && tp('assistantEnds'),
  ]
    .filter(Boolean)
    .join(' ');
}

/** The one preview of the page: what changes, and for a removal who takes each piece of open work. */
function PersonPreview({ view }: { view: PersonView }) {
  const t = useTranslations('members');
  const tp = useTranslations('members.person');
  const { person, dialog, role } = view;
  const kind = dialog?.kind;
  const work = kind === 'remove' ? person.work : [];
  const change = kind === 'role' && role && rolePreview(person.role, role);
  return (
    <PreviewConfirmCard
      title={kind ? tp(`confirm.${kind}.title`, { person: person.label }) : ''}
      open={dialog !== null}
      onOpenChange={(next) => !next && view.onClose()}
      closeLabel={t('actions.close')}
      confirmLabel={kind ? (work.length > 0 ? tp('handOverAndRemove') : tp(`confirm.${kind}.button`)) : ''}
      pendingLabel={kind === 'remove' ? tp('removing') : tp('saving')}
      cancelLabel={kind === 'remove' ? tp('keep') : t('actions.cancel')}
      errorMessage={tp('errors.failed')}
      consequence={kind && tp(`confirm.${kind}.consequence`)}
      confirmDisabled={work.some((group) => !view.receivers[group.key])}
      onConfirm={view.onConfirm}
      onCancel={noop}
    >
      {change && (
        <p className="text-text">
          <strong>{tp('fromTo', { from: t(`roles.${person.role}`), to: t(`roles.${change.will}`) })}</strong>{' '}
          <RoleChange change={change} />
        </p>
      )}
      {dialog?.kind === 'jobs' && (
        <p className="text-text">
          {dialog.names.length > 0 ? tp('onlyJobs', { jobs: dialog.names.join(', ') }) : tp('noJobs')}
        </p>
      )}
      {kind === 'pause' && <PauseKeeps person={person} />}
      {kind === 'choices' && <ChoiceLines view={view} />}
      {kind === 'remove' && (
        <div className="flex flex-col gap-4">
          {work.map((group) => (
            <GiveTo key={group.key} group={group} view={view} />
          ))}
          {work.length === 0 && <p className="text-text">{tp('nothingToHandOver')}</p>}
          <p className="text-text-2">{tp('history')}</p>
        </div>
      )}
      {view.error && (
        <div role="alert" className="mt-3 text-err-text">
          <p>{view.error === 'limit' ? t('errors.limit') : tp(`errors.${view.error}`)}</p>
          {view.left.length > 0 && (
            <ul className="ms-5 list-disc">
              {view.left.map(({ kind: what, label }, i) => (
                <li key={i}>{tp('leftItem', { what: tp(`one.${what}`), label })}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </PreviewConfirmCard>
  );
}

const SHOWN = 3;

/** One group of open work: how many, the first ones by name, and who takes them. */
function GiveTo({ group: { key, kind, items, choices }, view }: { group: WorkGroup; view: PersonView }) {
  const tp = useTranslations('members.person');
  const count = items.length;
  const held = items.filter((item) => item.held).length;
  const names = items
    .slice(0, SHOWN)
    .map(({ label }) => label)
    .filter(Boolean)
    .join('; ');
  const listed = count > SHOWN ? tp('andMore', { names, more: count - SHOWN }) : names;
  if (choices.length === 0)
    return (
      <p role="alert" className="text-err-text">
        {tp('nobodyToTake', { what: tp(`work.${kind}`, { count }), names: listed })}
      </p>
    );
  return (
    <div className="flex flex-col gap-1">
      <Field
        label={tp('giveTo', { what: tp(`work.${kind}`, { count }) })}
        help={[listed, kind !== 'job' && tp(`moves.${kind}`)].filter(Boolean).join(' · ')}
      >
        {(control) => (
          <Select
            {...control}
            value={view.receivers[key] ?? ''}
            onChange={(event) => view.onReceiver(key, event.target.value)}
          >
            <option value="">{tp('choose')}</option>
            {choices.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {held > 0 && (
        <p className="text-meta text-text-2">{tp('alreadyHeld', { count: held, person: view.person.label })}</p>
      )}
    </div>
  );
}

/** The line under the name: the work email and since when they are in the team. */
export function PersonLine({ person }: { person: Pick<PersonFacts, 'email' | 'since'> }) {
  return useTranslations('members.person')('line', { email: person.email, since: person.since });
}

/** "Pause access", or "Resume access" for someone paused: one button, so the keyboard stays on it when it changes. */
export function PauseAccess({ view: { person, onOpen } }: { view: PersonView }) {
  const tp = useTranslations('members.person');
  const kind = person.status === 'paused' ? 'resume' : 'pause';
  return lockedAs(person) ? null : <Button onClick={() => onOpen({ kind })}>{tp(`confirm.${kind}.button`)}</Button>;
}

/** Whether their access works now, with its icon and word. */
export function PersonState({ status }: { status: PersonFacts['status'] }) {
  const tp = useTranslations('members.person');
  const Icon = status === 'paused' ? CirclePause : Check;
  return (
    <Chip tone={status === 'active' ? 'ok' : 'neutral'} icon={<Icon aria-hidden="true" className="size-3.5" />}>
      {tp(`state.${status}`)}
    </Chip>
  );
}

/** Their last entries in this workspace's audit log: what and when. */
function Lately({ lately }: Pick<PersonFacts, 'lately'>) {
  const tp = useTranslations('members.person');
  const timeZone = zoneLabel(useTimeZone());
  const when = ({ at, day }: When) => tp(`when.${day}`, { value: at, timeZone });
  return (
    <Card title={tp('lately')} level={2}>
      {lately.length === 0 ? (
        <p className="text-body text-text-2">{tp('nothingYet')}</p>
      ) : (
        <ul className="flex flex-col gap-2 text-body">
          {lately.map((entry) => (
            <li key={entry.id} className="flex flex-wrap justify-between gap-x-4">
              <span className="text-text">{tp(`did.${entry.action}`)}</span>
              <span className="text-text-2">{when(entry.when)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
