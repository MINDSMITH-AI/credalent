// AIV-P1-382: "Profile" on Your account. There is no artboard; it follows the Connected apps section beside it (a
// heading, a lead line, the shared fields). Deviations, until the canvas draws it:
// - the display name is the only editable field, with Save as the page's one primary button;
// - the email is read only (it is the sign-in), and the time zone and language are the workspace's, shown as text, not
//   fields, with a line saying so: there is no per-person setting for either yet (shortcut in the page).
import { useTranslations, zoneLabel } from '@credalent/i18n/react';
import { Button, Input, Label } from '@credalent/ui';
import { useId } from 'react';
import { DISPLAY_NAME_MAX, type Profile, type ProfileView } from '../domain/profile.ts';

export function ProfileSection({ view, profile }: { view: ProfileView; profile: Pick<Profile, 'email' | 'timeZone'> }) {
  const t = useTranslations('account.profile');
  const tForm = useTranslations('forms');
  const id = useId();
  const error = `${id}-error`;
  const count = `${id}-count`;
  return (
    <section aria-labelledby={`${id}-title`} className="flex max-w-3xl flex-col gap-3">
      <h2 id={`${id}-title`} className="font-display text-section text-text">
        {t('title')}
      </h2>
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
          onBlur={view.onBlur}
          aria-required="true"
          aria-invalid={view.invalid || undefined}
          aria-describedby={view.invalid ? `${error} ${count}` : count}
        />
        <p id={count} className="text-meta text-text-2">
          {t('count', { count: view.value.length, max: DISPLAY_NAME_MAX })}
        </p>
        {view.invalid && (
          <p id={error} role="alert" className="text-meta font-bold text-err-text">
            {t('invalid')}
          </p>
        )}
        <dl className="flex flex-col gap-3">
          {[
            { term: t('email'), value: profile.email, hint: t('emailHint') },
            { term: t('timeZone'), value: zoneLabel(profile.timeZone) },
            { term: t('language'), value: t('english') },
          ].map(({ term, value, hint }) => (
            <div key={term}>
              <dt className="text-meta text-text-2">{term}</dt>
              <dd className="text-body break-words text-text">{value}</dd>
              {hint && <dd className="text-meta text-text-2">{hint}</dd>}
            </div>
          ))}
        </dl>
        <p className="text-meta text-text-2">{t('workspaceHint')}</p>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <Button type="submit" variant="primary" disabled={view.pending}>
            {view.pending ? t('saving') : tForm('save')}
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
