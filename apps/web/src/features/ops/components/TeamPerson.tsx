'use client';

import { OPERATOR_ROLES } from '@credalent/ops';
import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  Button,
  Card,
  Chip,
  Field,
  Input,
  Note,
  PreviewConfirmCard,
  SegmentedControl,
  Select,
  SuccessBanner,
} from '@credalent/ui';
import { Check, CirclePause, CircleSlash } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { auditHref } from '../domain/audit.ts';
import { dayWord } from '../domain/team.ts';
import type { TeamPersonFacts, TeamPersonView } from '../domain/teamPerson.ts';
import { RoleCan, RolePicker } from './TeamParts.tsx';

/*
 * One person in the team, from docs/01-design/artboards/A-TeamPerson.dc.html (9.3, AIV-P2-203). Deviations:
 * - "Signed in on" lists no device and no city: the app stores neither (ADR-029 Consequences). The card keeps
 *   "Sign out everywhere" and says what it does.
 * - The role's "can" lists are generated from the permission map, and the roles are a radio list, as on the add-people
 *   form (TeamInvite.tsx lists why).
 * - "Save the change", "Pause access", "Sign out everywhere" and "Remove from team" each open the shared preview card
 *   first; the artboard saves from the note and opens the hand-over in place.
 * - The hand-over has one choice, for the open support requests: "1 saved answer list" is not offered, because the
 *   saved answers are the whole team's and need no hand-over (the ticket says so; the dialog says so too). With no
 *   open requests the dialog asks only to confirm.
 * - "Her open requests stay with her" is left out of the role note: a person moved off Support keeps requests she can
 *   no longer answer, so the note would promise what the roles do not give.
 * - A change that makes or removes an Owner reads "Ask a second person to agree" and says that nothing changes until
 *   then (ADR-029 point 8). A control the viewer's role or the team rules refuse is not offered, with a line saying
 *   why (their own page, an Owner for an Admin, an Owner named in configuration).
 * - The state chip also reads "Paused" and "Access ended"; a last day is shown beside the join date, and a card "For how
 *   long?" (the add-people form's, not drawn here) sets or clears it: someone with a last day cannot be made an Owner,
 *   and the page says to clear it first.
 * - "Lately" shows each entry's audit action name and its date and time with the zone, not a sentence about what the
 *   action touched ("Answered CR-2041"): the log's values are not for this page. At most 5.
 */
export function TeamPerson({ view, emails }: { view: TeamPersonView; emails: boolean }) {
  const t = useTranslations('ops.team');
  const tp = useTranslations('ops.team.person');
  const { person, dialog } = view;
  const name = person.name ?? person.email;
  const { may } = person;
  const changed = view.role !== person.role;
  const asksRole = may.roles[view.role] === 'second_person';
  // Asked already and not yet agreed: said in place of the button (AIV-P2-237).
  const roleWaits = person.waiting.roles.includes(view.role);
  const locked = Object.values(may.roles).every((answer) => answer === 'no') && !may.pause && may.remove === 'no';
  // Open work needs someone to take it before the removal can be confirmed.
  const mustChoose = dialog?.kind === 'remove' && person.held.length > 0 && view.receiver === '';
  const asks = dialog?.kind === 'role' ? asksRole : dialog?.kind === 'remove' && may.remove === 'second_person';
  const roleNames = dialog?.kind === 'role' && {
    from: t(`roles.${person.role}.name`),
    to: t(`roles.${dialog.role}.name`),
  };
  const action = dialog?.kind === 'pause' ? (person.paused ? 'resume' : 'pause') : dialog?.kind;
  return (
    <div className="flex flex-col gap-4">
      <SuccessBanner>{view.done && tp(`done.${view.done}`, { name })}</SuccessBanner>
      {locked && (
        <Note>{tp(person.you ? 'locked.you' : person.configured ? 'locked.configured' : 'locked.owner')}</Note>
      )}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-6">
          <Card contentClassName="flex flex-col gap-4">
            <RolePicker
              legend={tp('role')}
              value={view.role}
              onChange={view.onRole}
              disabled={OPERATOR_ROLES.filter((role) => role !== person.role && may.roles[role] === 'no')}
              note={{ [person.role]: tp('roleNow') }}
            />
            {person.lastDay !== null && may.lastDay && <p className="text-meta text-text-2">{tp('ownerNoLastDay')}</p>}
            {person.waiting.roles.map((role) => (
              <Note key={role} as="output">
                <WaitingLink focus={view.done === 'waiting' && role === view.role}>
                  {tp('roleWaiting', { role: t(`roles.${role}.name`) })}
                </WaitingLink>
              </Note>
            ))}
            {changed && !roleWaits && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-body text-text">
                  <strong>
                    {tp('fromTo', { from: t(`roles.${person.role}.name`), to: t(`roles.${view.role}.name`) })}
                  </strong>{' '}
                  {tp(asksRole ? 'needsSecond' : emails ? 'told' : 'notTold')}
                </p>
                <Button variant="primary" onClick={() => view.onOpen({ kind: 'role', role: view.role })}>
                  {asksRole ? t('invite.ask') : tp('save')}
                </Button>
              </div>
            )}
          </Card>
          {may.lastDay && (
            <Card contentClassName="flex flex-col gap-4">
              <SegmentedControl
                legend={t('invite.howLong')}
                value={view.until ? 'until' : 'none'}
                onValueChange={(value) => view.onUntil(value === 'until')}
                options={[
                  { value: 'none', label: t('invite.noEnd') },
                  { value: 'until', label: t('invite.until') },
                ]}
              />
              {view.until && (
                <Field label={t('invite.lastDay')} help={t('invite.lastDayHelp')}>
                  {(control) => (
                    <Input
                      {...control}
                      type="date"
                      value={view.lastDay}
                      onChange={(event) => view.onLastDay(event.target.value)}
                    />
                  )}
                </Field>
              )}
              <Button
                className="self-start"
                disabled={!view.lastDayReady}
                onClick={() => view.onOpen({ kind: 'lastDay' })}
              >
                {tp('saveLastDay')}
              </Button>
            </Card>
          )}
          <Card contentClassName="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-card font-bold text-text">{tp('leaves', { name })}</h2>
              <p className="text-meta text-text-2">{tp('leavesLine')}</p>
            </div>
            {person.waiting.remove ? (
              <Note as="output">
                <WaitingLink focus={view.done === 'waiting'}>{tp('removeWaiting')}</WaitingLink>
              </Note>
            ) : (
              may.remove !== 'no' && <Button onClick={() => view.onOpen({ kind: 'remove' })}>{tp('remove')}</Button>
            )}
          </Card>
        </div>
        <div className="flex flex-col gap-6">
          <RoleCan role={view.role} />
          <Card contentClassName="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-card font-bold text-text">{tp('sessions')}</h2>
              <p className="text-meta text-text-2">{tp(person.signedIn ? 'sessionsLine' : 'neverSignedIn')}</p>
            </div>
            {may.signOut && person.signedIn && (
              <Button onClick={() => view.onOpen({ kind: 'signOut' })}>{tp('signOut')}</Button>
            )}
          </Card>
          <Lately person={person} />
        </div>
      </div>
      <PreviewConfirmCard
        title={action ? tp(`confirm.${action}.title`, { name }) : ''}
        open={dialog !== null}
        onOpenChange={(next) => !next && view.onClose()}
        closeLabel={t('close')}
        confirmLabel={
          asks
            ? t('invite.ask')
            : dialog?.kind === 'remove' && person.held.length > 0
              ? tp('handOverAndRemove')
              : action
                ? tp(`confirm.${action}.button`)
                : ''
        }
        pendingLabel={t('saving')}
        cancelLabel={dialog?.kind === 'remove' ? tp('keep') : t('cancel')}
        errorMessage={tp('errors.failed')}
        consequence={
          action &&
          (asks
            ? tp('needsSecond')
            : action === 'role'
              ? tp(emails ? 'told' : 'notTold')
              : action === 'lastDay'
                ? view.until
                  ? tp('lastDayUntil', { day: new Date(`${view.lastDay}T12:00:00Z`) })
                  : tp('lastDayNone')
                : tp(`confirm.${action}.consequence`))
        }
        confirmDisabled={mustChoose}
        onConfirm={view.onConfirm}
        onCancel={noop}
      >
        {roleNames && <p className="font-bold text-text">{tp('fromTo', roleNames)}</p>}
        {dialog?.kind === 'remove' && (
          <div className="flex flex-col gap-3">
            {person.held.length > 0 &&
              (person.receivers.length > 0 ? (
                <Field
                  label={tp('giveTo', { count: person.held.length })}
                  help={tp('heldList', { requests: person.held.join(', ') })}
                >
                  {(control) => (
                    <Select
                      {...control}
                      value={view.receiver}
                      onChange={(event) => view.onReceiver(event.target.value)}
                    >
                      <option value="">{tp('choose')}</option>
                      {person.receivers.map((receiver) => (
                        <option key={receiver.id} value={receiver.id}>
                          {receiver.name}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              ) : (
                <p role="alert" className="text-err-text">
                  {tp('nobodyToTake', { count: person.held.length })}
                </p>
              ))}
            <p className="text-text-2">{tp(person.held.length > 0 ? 'savedAnswers' : 'noOpenWork')}</p>
            <p className="text-text-2">{tp('history')}</p>
          </div>
        )}
        {view.error && (
          <p role="alert" className="mt-3 text-err-text">
            {tp(`errors.${view.error}`)}
          </p>
        )}
      </PreviewConfirmCard>
    </div>
  );
}

const noop = () => {};

const takeFocus = (element: HTMLElement | null) => element?.focus();

/**
 * A waiting note's link to the console home, where the request is agreed or taken back (AIV-P2-237). `focus`: it has
 * just replaced the button that was confirmed, so the focus moves to it.
 */
function WaitingLink({ focus, children }: { focus: boolean; children: string }) {
  return (
    <Link href="/ops" className="underline underline-offset-2" {...(focus && { ref: takeFocus })}>
      {children}
    </Link>
  );
}

/** The line under the name: the work email, the day they joined and, when their access ends by itself, the last day. */
export function PersonLine({ person }: { person: Pick<TeamPersonFacts, 'email' | 'joinedAt' | 'lastDay'> }) {
  const tp = useTranslations('ops.team.person');
  return (
    <>
      {tp('line', { email: person.email, joined: person.joinedAt })}
      {person.lastDay && ` · ${tp('lastDay', { day: new Date(`${person.lastDay}T12:00:00Z`) })}`}
    </>
  );
}

/** Whether their access works now, with its icon and word, and the button that pauses or resumes it. */
export function PersonState({ view }: { view: TeamPersonView }) {
  const tp = useTranslations('ops.team.person');
  const { person } = view;
  const ended = person.lastDay !== null && person.now.toISOString().slice(0, 10) > person.lastDay;
  const state = person.paused ? 'paused' : ended ? 'ended' : 'active';
  const Icon = { paused: CirclePause, ended: CircleSlash, active: Check }[state];
  return (
    <>
      <Chip tone={state === 'active' ? 'ok' : 'neutral'} icon={<Icon aria-hidden="true" className="size-3.5" />}>
        {tp(`state.${state}`)}
      </Chip>
      {person.may.pause && (
        <Button onClick={() => view.onOpen({ kind: 'pause' })}>{tp(person.paused ? 'resume' : 'pause')}</Button>
      )}
    </>
  );
}

/** Their last entries in the platform audit log: what and when, with the way to the whole log. */
function Lately({ person }: { person: TeamPersonFacts }) {
  const tp = useTranslations('ops.team.person');
  const ta = useTranslations('ops.audit');
  const timeZone = useTimeZone();
  return (
    <Card title={tp('lately')} level={2} contentClassName="flex flex-col gap-3">
      {person.lately.length === 0 ? (
        <p className="text-body text-text-2">{tp('nothingYet')}</p>
      ) : (
        <ul className="flex flex-col gap-2 text-body">
          {person.lately.map((entry) => (
            <li key={entry.id} className="flex flex-wrap justify-between gap-x-4">
              <span className="text-text">{ta(`actionNames.${entry.action}`)}</span>
              <span className="text-text-2">
                {tp(`when.${dayWord(entry.at, person.now, timeZone)}`, {
                  value: entry.at,
                  timeZone: zoneLabel(timeZone),
                })}
              </span>
            </li>
          ))}
        </ul>
      )}
      {person.userId && (
        <Link
          href={auditHref({ actor: person.userId }) as Route}
          className="self-start text-text underline underline-offset-2"
        >
          {tp('seeAll')}
        </Link>
      )}
    </Card>
  );
}
