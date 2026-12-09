// AIV-P1-382: "Profile" on Your account. There is no artboard; it follows the Connected apps section beside it (a
// heading, a lead line, the shared fields). Deviations, until the canvas draws it:
// - the display name is the only editable field, with Save as the page's one primary button;
// - the email is read only (it is the sign-in), and the time zone and language are the workspace's, shown read only with
//   a line saying so: there is no per-person setting for either yet (shortcut in the page).
import { useTranslations, zoneLabel } from '@credalent/i18n/react';
import { Button, Input, Label } from '@credalent/ui';
import { useId } from 'react';
import { DISPLAY_NAME_MAX, type Profile, type ProfileView } from '../domain/profile.ts';

export function ProfileSection({ view, profile }: { view: ProfileView; profile: Pick<Profile, 'email' | 'timeZone'> }) {
  const t = useTranslations('account.profile');
  const id = useId();
  const hint = `${id}-hint`;
  const error = `${id}-error`;
  return (
    <section aria-labelledby={`${id}-title`} className="flex max-w-3xl flex-col gap-3">
      <h2 id={`${id}-title`} className="font-display text-section text-text">
        {t('title')}
      </h2>
      <p className="text-meta text-text-2">{t('intro')}</p>
      <form
        noValidate
        className="flex max-w-md flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void view.onSubmit();
        }}
      >
        <Label htmlFor={`${id}-name`}>{t('displayName')}</Label>
        <Input
          id={`${id}-name`}
          name="displayName"
          autoComplete="name"
          maxLength={DISPLAY_NAME_MAX}
          value={view.value}
          onChange={(event) => view.onChange(event.target.value)}
          aria-required="true"
          aria-invalid={view.invalid || undefined}
          aria-describedby={`${hint}${view.invalid ? ` ${error}` : ''}`}
        />
        <p id={hint} className="text-meta text-text-2">
          {t('displayNameHint')}
        </p>
        {view.invalid && (
          <p id={error} role="alert" className="text-meta font-semibold text-err-text">
            {t('invalid')}
          </p>
        )}
        <Label htmlFor={`${id}-email`}>{t('email')}</Label>
        <Input id={`${id}-email`} value={profile.email} readOnly />
        <p className="text-meta text-text-2">{t('emailHint')}</p>
        <Label htmlFor={`${id}-zone`}>{t('timeZone')}</Label>
        <Input id={`${id}-zone`} value={zoneLabel(profile.timeZone)} readOnly />
        <Label htmlFor={`${id}-language`}>{t('language')}</Label>
        <Input id={`${id}-language`} value={t('english')} readOnly />
        <p className="text-meta text-text-2">{t('workspaceHint')}</p>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <Button type="submit" variant="primary" disabled={view.pending}>
            {view.pending ? t('saving') : t('save')}
          </Button>
          <output className="text-body text-text">{view.done && t('saved')}</output>
        </div>
        {view.failed && (
          <p role="alert" className="text-body text-err-text">
            {t('failed')}
          </p>
        )}
      </form>
    </section>
  );
}
