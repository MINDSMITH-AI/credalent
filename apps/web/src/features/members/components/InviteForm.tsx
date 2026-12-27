import { useTranslations } from '@credalent/i18n/react';
import { ASSIGNABLE_ROLES, type Role } from '@credalent/workspaces';
import { Button, DialogClose, DialogFooter, Input, Label, Note, Select } from '@credalent/ui';
import { useState } from 'react';
import { parseInviteForm, placeFor, type InviteState, type Option, type Places } from '../domain/members.ts';
import { InviteLinkPanel, type InviteLinkPanelProps } from './InviteLinkPanel.tsx';
import { JobPicker } from './JobPicker.tsx';

type InviteFormProps = {
  action: (form: FormData) => void;
  state: InviteState;
  pending: boolean;
  role: Role;
  onRoleChange: (role: Role) => void;
  showPicker: boolean;
  jobs: Option[];
  clients: Option[] | null;
  /** Off (OUTBOUND, AIV-P1-165), the form makes a link the admin sends themselves instead of an email (AIV-P1-205). */
  outbound: boolean;
  /** The link just made, shown once; null when none or when it was emailed. */
  link: InviteLinkPanelProps | null;
  /** Places used and the plan's limit (AIV-P2-207); null where nothing is limited. */
  places?: Places | null;
};

/**
 * "Invite member", inside its dialog (AIV-P1-108): email, role, the title shown in the app, and for hiring owners and
 * interviewers their jobs. Under the role, what it does to the places (AIV-P2-207, R-TeamInvite artboard's summary): a
 * paying role's count after this, or "Free, no place used"; with no place left the button is off, and the server
 * refuses it whatever the page says. Deviation: one line under the role, not the artboard's side card, as this form is
 * still the dialog (the Add people page is AIV-P2-209).
 */
export function InviteForm(props: InviteFormProps) {
  const { action, state, pending, role, onRoleChange, showPicker, jobs, clients, outbound, link, places } = props;
  const place = places ? placeFor(role, places) : null;
  const full = !!place && !place.free && place.full;
  const t = useTranslations('members');
  // noValidate: the schema refuses a bad address here, in our words; the server checks the whole form again.
  const [emailInvalid, setEmailInvalid] = useState(false);
  const emailError = emailInvalid || state.error === 'email';
  return (
    <div className="flex flex-col gap-3">
      <output className="block text-body text-text">
        {state.invited &&
          !state.invited.path &&
          t('invite.sent', { email: state.invited.email, expiresAt: new Date(state.invited.expiresAt) })}
      </output>
      {link && <InviteLinkPanel {...link} />}
      {/* Keyed on the result, so a refused submit shows what was typed and a sent one clears the form. */}
      <form
        key={JSON.stringify(state)}
        action={action}
        noValidate
        onSubmit={(event) => {
          const checked = parseInviteForm(new FormData(event.currentTarget));
          const invalid = 'error' in checked && checked.error === 'email';
          setEmailInvalid(invalid);
          if (!invalid) return;
          event.preventDefault();
          event.currentTarget.querySelector<HTMLInputElement>('#invite-email')?.focus();
        }}
        className="flex flex-col gap-3"
      >
        <Label htmlFor="invite-email">{t('invite.email')}</Label>
        <Input
          id="invite-email"
          name="email"
          type="email"
          required
          maxLength={254}
          autoComplete="off"
          defaultValue={state.values.email}
          aria-invalid={emailError || undefined}
          aria-describedby={emailError ? 'invite-email-error' : undefined}
          onChange={() => setEmailInvalid(false)}
        />
        {emailError && (
          <p id="invite-email-error" role="alert" className="text-meta text-err-text">
            {t('invite.errors.email')}
          </p>
        )}
        <Label htmlFor="invite-name">
          {t('invite.name')} <span className="ms-1 font-normal text-text-2">{t('invite.optional')}</span>
        </Label>
        <Input
          id="invite-name"
          name="name"
          maxLength={120}
          autoComplete="off"
          defaultValue={state.values.name}
          aria-describedby="invite-name-hint"
        />
        <p id="invite-name-hint" className="text-meta text-text-2">
          {t('invite.nameHint')}
        </p>
        <Label htmlFor="invite-role">{t('invite.role')}</Label>
        <Select
          id="invite-role"
          name="role"
          value={role}
          onChange={(event) => onRoleChange(event.target.value as Role)}
        >
          {ASSIGNABLE_ROLES.map((r) => (
            <option key={r} value={r}>
              {t(`roles.${r}`)}
            </option>
          ))}
        </Select>
        {place && (
          <p className="text-meta text-text-2">
            <b className="text-text">
              {place.free ? t('places.free') : t('places.after', { after: place.after, limit: place.limit })}
            </b>{' '}
            {t(place.free ? 'places.freeWhy' : 'places.paysWhy')}
          </p>
        )}
        {full && (
          <Note tone="warn" lead={t('places.fullLead')}>
            {t('places.full')}
          </Note>
        )}
        <Label htmlFor="invite-title-field">
          {t('invite.jobTitle')} <span className="ms-1 font-normal text-text-2">{t('invite.optional')}</span>
        </Label>
        <Input
          id="invite-title-field"
          name="title"
          maxLength={120}
          defaultValue={state.values.title}
          aria-describedby="invite-title-hint"
        />
        <p id="invite-title-hint" className="text-meta text-text-2">
          {t('invite.jobTitleHint')}
        </p>
        {showPicker ? (
          <JobPicker
            jobs={jobs}
            clients={clients}
            errorId={state.error === 'jobsRequired' ? 'invite-error' : undefined}
          />
        ) : (
          <p className="text-meta text-text-2">{t('invite.allJobs')}</p>
        )}
        {state.error && state.error !== 'email' && (
          <p id="invite-error" role="alert" className="text-body text-err-text">
            {t(`invite.errors.${state.feature ? 'limit' : state.error}`)}
          </p>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button>{t('actions.cancel')}</Button>
          </DialogClose>
          <Button type="submit" variant="primary" disabled={pending || full}>
            {t(outbound ? 'invite.submit' : 'invite.submitLink')}
          </Button>
        </DialogFooter>
      </form>
    </div>
  );
}
