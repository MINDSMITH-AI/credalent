import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  buttonClassName,
  Card,
  Field,
  FormFooter,
  Input,
  Note,
  PreviewConfirmCard,
  SendIcon,
  Textarea,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { EmailPreview } from '@/features/decision-pack';
import { WORDS_MAX, type AddPeopleView } from '../domain/addPeople.ts';
import type { Option } from '../domain/members.ts';
import { RoleCards, RoleLists, Sent, TEAM } from './AddPeopleParts.tsx';
import { JobPicker } from './JobPicker.tsx';

/*
 * "Add people", from docs/01-design/artboards/R-TeamInvite.dc.html (11.2, AIV-P2-209). Deviations:
 * - "What can they see?" has no "A group" choice (groups are AIV-P2-216, #1968): it is the job checkboxes, with an
 *   agency's clients, and shows only for hiring owners and interviewers; admins and recruiters see every job, and a
 *   per-job choice for recruiters is AIV-P2-215 (#1965). The artboard shows it for recruiters too.
 * - The role cards are the shared card radios (centred, with arrow keys), not the artboard's left-aligned pressed
 *   buttons, and Admin reads "Workspace admin", the role's name everywhere else in the app.
 * - The "can" and "Cannot" lists are worded to what the permission table gives each role, not the artboard's lines: the
 *   "can" lines are the join page's (the invitee reads the same), a recruiter approves scoring guides and records
 *   decisions (ADR-029 point 9), a hiring owner does not record the decision ("Say who goes forward" is left out), and
 *   "Remove the owner" and "See jobs of other groups" are replaced by what the code refuses today.
 * - "Hiring owner: Decides for one or more jobs." reads "Approves the scoring guide for their jobs.", for the same reason.
 * - Where the plan limits nothing (the pilot) the summary says nothing about places; the artboard always shows a count.
 * - The primary button opens the shared preview card first (who is added, and the email as it leaves); "See the email"
 *   opens that same preview and is a button, not a link to the email artboard. Nothing is sent before Confirm.
 * - Problems with an address are named under the field once it is left or sending is tried, and "Choose the jobs" under
 *   the checkboxes; the artboard draws neither. The words field counts its characters.
 * - Cancel and the send button are in the page's bottom bar (`FormFooter`, DESIGN.md "Bottom bar"), not in the summary
 *   card where the artboard draws them: the newer rule wins. "Send N invitations" keeps its verb; "See the email" stays
 *   in the card.
 * - No name and no job title for the person: the artboard has neither field, so an invitation from Team sets neither
 *   (the invitee writes their own name when they join).
 * - Where no email is sent (OUTBOUND off) the lead and the button say so, "See the email" is not shown, and after
 *   sending each link is shown once to copy. After sending, the form is replaced by who was invited, with "Add more
 *   people"; the artboard draws no state after sending.
 */
type Props = {
  view: AddPeopleView;
  jobs: Option[];
  clients: Option[] | null;
  /** Off (OUTBOUND), no email leaves: each person's link is shown once to copy instead. */
  outbound: boolean;
};

export function AddPeople({ view, jobs, clients, outbound }: Props) {
  const t = useTranslations('members');
  const tPlaces = useTranslations('members.places');
  const tForms = useTranslations('forms');
  if (view.result) return <Sent view={view} outbound={outbound} />;
  const count = view.addresses.length;
  const role = t(`roles.${view.role}`);
  const { place } = view;
  const full = !!place && !place.free && place.full;
  const send = t(outbound ? 'add.send' : 'add.makeLinks', { count });
  const named = [
    ...(clients ?? []).filter((c) => view.access.clientIds.includes(c.value)),
    ...jobs.filter((j) => view.access.jobIds.includes(j.value)),
  ].map((option) => option.label);
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <div className="flex flex-col gap-5">
        <Card>
          <Field
            label={t('add.email')}
            help={t.rich('add.emailHelp', { link: many })}
            error={
              view.problems.length > 0 && (
                <span className="flex flex-col">
                  {view.problems.map(({ address, problem }) => (
                    <span key={address} className="wrap-anywhere">
                      {t(`add.problems.${problem}`, { address })}
                    </span>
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
          <RoleCards legend={t('add.what')} value={view.role} onChange={view.onRole} />
        </Card>
        {view.scoped && (
          <Card contentClassName="flex flex-col gap-3">
            <h2 className="text-card font-bold text-text">{t('add.see')}</h2>
            {/* The picker's checkboxes are its own; their ticks are read here on every change. */}
            <form
              onSubmit={(event) => event.preventDefault()}
              onChange={(event) => {
                const ticked = new FormData(event.currentTarget);
                view.onAccess(ticked.getAll('jobIds').map(String), ticked.getAll('clientIds').map(String));
              }}
            >
              <JobPicker jobs={jobs} clients={clients} errorId={view.jobsMissing ? 'add-jobs-error' : undefined} />
            </form>
            {view.jobsMissing && (
              <p id="add-jobs-error" role="alert" className="text-body text-err-text">
                {t('invite.errors.jobsRequired')}
              </p>
            )}
          </Card>
        )}
        <Card>
          <Field label={t('add.words')} help={t('add.wordsCount', { count: view.words.length, max: WORDS_MAX })}>
            {(control) => (
              <Textarea
                {...control}
                rows={2}
                maxLength={WORDS_MAX}
                placeholder={t('add.wordsPlaceholder')}
                value={view.words}
                onChange={(event) => view.onWords(event.target.value)}
              />
            )}
          </Field>
        </Card>
      </div>
      <div className="flex flex-col gap-5">
        <RoleLists role={view.role} />
        <Card contentClassName="flex flex-col gap-3.5">
          <p className="text-body text-text">
            {t.rich('add.summary', {
              count,
              role,
              n: big,
              b: bold,
            })}
          </p>
          {place && (
            <div>
              <b className="text-text">
                {place.free ? tPlaces('free') : tPlaces('after', { after: place.after, limit: place.limit })}
              </b>
              <p className="text-meta text-text-2">{tPlaces(place.free ? 'freeWhy' : 'paysWhy')}</p>
            </div>
          )}
          {full && (
            <Note tone="warn" lead={tPlaces('fullLead')}>
              {tPlaces('full')}
            </Note>
          )}
          {outbound && (
            <Button variant="ghost" className="self-start" disabled={count === 0 || full} onClick={view.onPreview}>
              {t('add.seeEmail')}
            </Button>
          )}
        </Card>
      </div>
      <PreviewConfirmCard
        title={t('add.preview.title', { count, role })}
        open={view.previewOpen}
        onOpenChange={(next) => !next && view.onClosePreview()}
        closeLabel={t('actions.close')}
        confirmLabel={send}
        pendingLabel={t('add.preview.sending')}
        cancelLabel={tForms('cancel')}
        errorMessage={t('add.errors.failed')}
        consequence={t(outbound ? 'add.preview.consequence' : 'add.preview.consequenceLink', { count })}
        onConfirm={view.onConfirm}
        onCancel={noop}
      >
        <div className="flex flex-col gap-3">
          <ul aria-label={t('add.preview.list')} className="flex flex-col gap-1">
            {view.addresses.map((address) => (
              <li key={address} className="flex flex-wrap justify-between gap-x-4">
                <span className="font-bold wrap-anywhere">{address}</span>
                <span className="text-text-2">{role}</span>
              </li>
            ))}
          </ul>
          {named.length > 0 && <p className="text-text-2">{t('add.preview.jobs', { jobs: named.join(', ') })}</p>}
          <EmailPreview email={view.email} to={view.addresses} />
          {view.emailFailed && <p className="text-text-2">{t('add.preview.noEmail')}</p>}
          {view.error && (
            <p role="alert" className="text-err-text">
              {t(`add.errors.${view.error}`)}
            </p>
          )}
        </div>
      </PreviewConfirmCard>
      <FormFooter>
        <Link href={TEAM} className={buttonClassName('ghost')}>
          {tForms('cancel')}
        </Link>
        <Button variant="primary" disabled={count === 0 || full} onClick={view.onPreview}>
          <SendIcon />
          {send}
        </Button>
      </FormFooter>
    </div>
  );
}

const noop = () => {};
const many = (chunks: ReactNode) => (
  <Link href={'/app/settings/members/import' as Route} className="text-action-text underline">
    {chunks}
  </Link>
);
const big = (chunks: ReactNode) => <b className="text-title">{chunks}</b>;
const bold = (chunks: ReactNode) => <b>{chunks}</b>;
