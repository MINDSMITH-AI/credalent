'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  ButtonRow,
  Button,
  buttonClassName,
  Card,
  Field,
  Input,
  Note,
  PreviewConfirmCard,
  SegmentedControl,
  SuccessBanner,
} from '@credalent/ui';
import Link from 'next/link';
import type { TeamInviteView } from '../domain/teamInvite.ts';
import { CopyLinkRow, RoleCan, RolePicker } from './TeamParts.tsx';

/*
 * "Add people to your team", from docs/01-design/artboards/A-TeamInvite.dc.html (9.2, AIV-P2-202). Deviations:
 * - The role's "can", "Only with a second person" and "Cannot" lists are generated from the permission map the server
 *   checks, with its action names, not the artboard's hand-written lines; an action no page checks yet is left out
 *   (domain/team.ts `UNBUILT_ACTIONS`). So "Cannot" is longer than drawn, and Sales has no "Give a longer trial".
 * - The roles are a radio list (the shared RadioGroup), one line each, not seven pressable cards: the shared card
 *   radios are icon tiles five to a row, and the artboard's "pick" is not a shared component.
 * - The owner button reads "Ask a second person to agree", not "Ask Sami to agree", and the note "A second owner must
 *   also say yes." names nobody: any other Owner may agree (ADR-029 point 8).
 * - Sending opens the shared preview card first ("who gets which role"), as the ticket asks; the artboard sends at once.
 * - "Last day" is the browser's date field, not a text field reading "Wed 31 Mar 2027"; it is hidden for an Owner, who
 *   has no last day (ADR-029 point 3), with a line that says so.
 * - Problems with an address are named under the field once it is left or sending is tried; the artboard draws none.
 * - Where no email is sent (OUTBOUND off) the lead says so, and after sending each link is shown once to copy.
 * - After sending, the form is replaced by what happened, with "Add more people"; the artboard returns to the list.
 */
export function TeamInvite({ view, emails }: { view: TeamInviteView; emails: boolean }) {
  const t = useTranslations('ops.team');
  const count = view.addresses.length;
  const role = t(`roles.${view.role}.name`);
  const { result } = view;
  if (result)
    return (
      <div className="flex flex-col gap-4">
        <SuccessBanner>
          {result.waiting ? (
            t('invite.waiting')
          ) : (
            <span className="flex min-w-0 flex-1 flex-col gap-3">
              {/* Only the invitations made now are counted: an address that already held one got nothing new. */}
              {result.people.some((person) => person.sent) &&
                t(emails ? 'invite.sent' : 'invite.made', {
                  count: result.people.filter((person) => person.sent).length,
                })}
              {result.people.map((person) => (
                <span key={person.email} className="flex flex-col gap-1">
                  <span className="font-bold">
                    {person.sent ? person.email : t('invite.already', { email: person.email })}
                  </span>
                  {person.link && (
                    <CopyLinkRow
                      label={t('invited.linkFor', { email: person.email })}
                      link={person.link}
                      onCopy={view.onCopy}
                    />
                  )}
                </span>
              ))}
            </span>
          )}
        </SuccessBanner>
        <ButtonRow
          secondary={<Button onClick={view.onAddMore}>{t('invite.more')}</Button>}
          main={
            <Link href="/ops/team" className={buttonClassName('primary')}>
              {t('invite.back')}
            </Link>
          }
        />
      </div>
    );
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <div className="flex flex-col gap-6">
        <Card>
          <Field
            label={t('invite.email')}
            help={t('invite.emailHelp')}
            error={
              view.problems.length > 0 && (
                <span className="flex flex-col">
                  {view.problems.map(({ address, problem }) => (
                    <span key={address}>{t(`invite.problems.${problem}`, { address })}</span>
                  ))}
                </span>
              )
            }
          >
            {(control) => (
              <Input
                {...control}
                type="text"
                inputMode="email"
                autoComplete="off"
                spellCheck={false}
                value={view.emails}
                onChange={(event) => view.onEmails(event.target.value)}
                onBlur={view.onBlur}
              />
            )}
          </Field>
        </Card>
        <Card>
          <RolePicker legend={t('invite.what')} value={view.role} onChange={view.onRole} />
        </Card>
        <Card contentClassName="flex flex-col gap-4">
          {view.role === 'owner' ? (
            <>
              <h2 className="text-card font-bold text-text">{t('invite.howLong')}</h2>
              <p className="text-body text-text-2">{t('invite.ownerNoLastDay')}</p>
            </>
          ) : (
            <SegmentedControl
              legend={t('invite.howLong')}
              value={view.until ? 'until' : 'none'}
              onValueChange={(value) => view.onUntil(value === 'until')}
              options={[
                { value: 'none', label: t('invite.noEnd') },
                { value: 'until', label: t('invite.until') },
              ]}
            />
          )}
          {view.until && (
            <Field
              label={t('invite.lastDay')}
              help={t('invite.lastDayHelp')}
              error={view.lastDayProblem && t(`invite.lastDayProblems.${view.lastDayProblem}`)}
            >
              {(control) => (
                <Input
                  {...control}
                  type="date"
                  value={view.lastDay}
                  onChange={(event) => view.onLastDay(event.target.value)}
                  onBlur={view.onBlur}
                />
              )}
            </Field>
          )}
        </Card>
      </div>
      <div className="flex flex-col gap-6">
        <RoleCan role={view.role} />
        {view.asks && (
          <Note tone="warn" lead={t('invite.ownerLead')}>
            {t('invite.ownerNote')}
          </Note>
        )}
        <Card contentClassName="flex flex-col gap-4">
          <p className="text-body text-text">{t('invite.summary', { count, role })}</p>
          <ButtonRow
            cancel={
              <Link href="/ops/team" className={buttonClassName('ghost')}>
                {t('cancel')}
              </Link>
            }
            main={
              <Button variant="primary" className="flex-1" disabled={count === 0} onClick={view.onPreview}>
                {view.asks ? t('invite.ask') : t('invite.send', { count })}
              </Button>
            }
          />
        </Card>
      </div>
      <PreviewConfirmCard
        title={view.asks ? t('invite.previewAsk', { count, role }) : t('invite.previewTitle', { count, role })}
        open={view.previewOpen}
        onOpenChange={(next) => !next && view.onClosePreview()}
        closeLabel={t('close')}
        confirmLabel={view.asks ? t('invite.ask') : t('invite.send', { count })}
        pendingLabel={t('saving')}
        cancelLabel={t('cancel')}
        errorMessage={t('invite.errors.failed')}
        consequence={t(view.asks ? 'invite.consequenceAsk' : emails ? 'invite.consequence' : 'invite.consequenceLink')}
        onConfirm={view.onConfirm}
        onCancel={noop}
      >
        <ul aria-label={t('invite.previewList')} className="flex flex-col gap-1">
          {view.addresses.map((address) => (
            <li key={address} className="flex flex-wrap justify-between gap-x-4">
              <span className="wrap-anywhere font-bold">{address}</span>
              <span className="text-text-2">{role}</span>
            </li>
          ))}
        </ul>
        {view.until && (
          <p className="mt-3 text-text-2">
            {t('invite.previewLastDay', { day: new Date(`${view.lastDay}T12:00:00Z`) })}
          </p>
        )}
        {view.error && (
          <p role="alert" className="mt-3 text-err-text">
            {t(`invite.errors.${view.error}`)}
          </p>
        )}
      </PreviewConfirmCard>
    </div>
  );
}

const noop = () => {};
