// Write a message (AIV-P2-190), ported from A-NotifyNew.dc.html. Deviations:
// - No phone option or preview (phone is AIV-P2-195) and no "Also in Arabic. Drafted for you" (Arabic is not built).
// - Candidates cannot be picked yet: candidate accounts are not counted, so the 500 limit could not be kept.
// - "Is it service news?" (drawn nowhere) shows only once candidates can be picked.
// - "Ask Rania to approve" names nobody: over 500 people the button reads "Ask a second person to send" (AIV-P2-226),
//   and anyone whose role may agree can, from the console home.
// - The role choices are checkboxes, not toggle tiles. "Opens" is a fixed list of app pages that every chosen role may
//   open, and "A page in the app" and "Help and support" are two of them.
// - "Choose from a list" is offered only to a role that may see workspaces.
// - The email preview names no recipient ("To Ayesha Perera"): the console shows counts, never names.
// - The breadcrumb is "Notifications / Write a message", which the artboard does not draw (AIV-P1-764).
import { useFormatter, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  AUDIENCE_ROLES,
  BODY_MAX,
  BUTTON_MAX,
  CANDIDATES_OPEN,
  NOTIFICATION_KINDS,
  SCOPES,
  sendTime,
  targetsFor,
  TITLE_MAX,
  type AudienceRole,
} from '@credalent/notifications';
import {
  ButtonRow,
  Button,
  buttonClassName,
  Card,
  CardRadioGroup,
  Checkbox,
  Field,
  Input,
  Note,
  Pager,
  PreviewConfirmCard,
  SegmentedControl,
  Select,
  Textarea,
  Tile,
} from '@credalent/ui';
import { Bell, Megaphone } from 'lucide-react';
import { useId, useState, type Ref } from 'react';
import { inScope, needsSecondPerson, type ComposeFacts, type ComposeView } from '../domain/messages.ts';

const PAGE = 10;
type MemberRole = Exclude<AudienceRole, 'candidate'>;

const step = (number: number, title: string) => (
  <span className="flex items-center gap-2">
    <span
      aria-hidden="true"
      className="grid size-6 place-items-center rounded-full border border-border-strong text-meta"
    >
      {number}
    </span>
    {title}
  </span>
);

function Workspaces({ names, view }: { names: NonNullable<ComposeFacts['names']>; view: ComposeView }) {
  const t = useTranslations('ops.messages.compose');
  const tp = useTranslations('pager');
  const [page, setPage] = useState(0);
  const pages = Math.ceil(names.length / PAGE);
  const chosen = view.form.workspaceIds;
  return (
    <fieldset className="flex flex-col">
      <legend className="sr-only">{t('chooseList')}</legend>
      {names.slice(page * PAGE, (page + 1) * PAGE).map((w) => (
        <Checkbox
          key={w.id}
          label={w.name}
          checked={chosen.includes(w.id)}
          onChange={(e) =>
            view.onChange({
              workspaceIds: e.target.checked ? [...chosen, w.id] : chosen.filter((id) => id !== w.id),
            })
          }
        />
      ))}
      {pages > 1 && (
        <Pager
          page={page}
          pages={pages}
          onPage={setPage}
          label={tp('label')}
          previousLabel={tp('previous')}
          nextLabel={tp('next')}
          status={tp('status', { page: page + 1, pages })}
        />
      )}
    </fieldset>
  );
}

type Props = { facts: ComposeFacts; view: ComposeView & { formRef?: Ref<HTMLFormElement> } };

export function ComposeMessage({ facts, view }: Props) {
  const t = useTranslations('ops.messages.compose');
  const tm = useTranslations('ops.messages');
  const { form, count, onChange } = view;
  const zone = zoneLabel('Asia/Dubai');
  const tooMany = needsSecondPerson(count);
  // A button that only asks says so (AIV-P2-226); the server counts again and is the control.
  const send = tooMany ? t('askSecond') : form.when === 'now' ? t('sendNow') : t('planIt');
  const reasonId = useId();
  const audienceId = useId();
  const missingId = useId();
  const format = useFormatter();
  const roleCount = (role: MemberRole) => new Set(inScope(facts, form).flatMap((w) => w[role])).size;
  const labels = { title: 'titleLabel', body: 'bodyLabel', button: 'button', day: 'day', time: 'time' } as const;
  const missing = view.missing.map((field) => t(labels[field], { zone }));
  // Why the count is nobody, in the order the form asks.
  const noAudience =
    form.roles.length > 0 && form.scope === 'problem' && !form.problemId
      ? t('chooseProblemFirst')
      : form.roles.length > 0 && form.scope === 'chosen' && form.workspaceIds.length === 0
        ? t('chooseWorkspaceFirst')
        : form.roles.length > 0
          ? t('nobody')
          : t('chooseFirst');
  const { past } = view;
  const scopes = SCOPES.filter((s) => (s === 'chosen' ? facts.names : s === 'problem' ? facts.problems.length : true));
  const kinds = NOTIFICATION_KINDS.filter((k) => k !== 'act_now' || facts.mayActNow);
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <form
        ref={view.formRef}
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          view.onReview();
        }}
      >
        <Card as="section" level={2} title={step(1, t('who'))}>
          <div className="flex flex-col gap-4">
            <fieldset className="flex flex-col">
              <legend className="sr-only">{t('who')}</legend>
              {AUDIENCE_ROLES.map((role) => (
                <Checkbox
                  key={role}
                  label={
                    role === 'candidate'
                      ? t('candidatesUnavailable', { role: tm(`role.${role}`) })
                      : t('roleCount', { role: tm(`role.${role}`), count: roleCount(role) })
                  }
                  disabled={role === 'candidate' && !CANDIDATES_OPEN}
                  aria-describedby={role === 'candidate' && !CANDIDATES_OPEN ? reasonId : undefined}
                  checked={form.roles.includes(role)}
                  onChange={(e) =>
                    onChange({
                      roles: e.target.checked ? [...form.roles, role] : form.roles.filter((r) => r !== role),
                    })
                  }
                />
              ))}
              {!CANDIDATES_OPEN && (
                <p id={reasonId} className="text-meta text-text-2">
                  {t('candidatesReason')}
                </p>
              )}
            </fieldset>
            <Field label={t('workspaces')}>
              {(control) => (
                <Select
                  {...control}
                  value={form.scope}
                  onChange={(e) => onChange({ scope: e.target.value as typeof form.scope })}
                >
                  {scopes.map((s) => (
                    <option key={s} value={s}>
                      {tm(`scope.${s}`)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            {form.scope === 'problem' && (
              <Field label={t('problem')}>
                {(control) => (
                  <Select {...control} value={form.problemId} onChange={(e) => onChange({ problemId: e.target.value })}>
                    <option value="">{t('chooseProblem')}</option>
                    {facts.problems.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}
            {form.scope === 'chosen' && facts.names && <Workspaces names={facts.names} view={view} />}
            {CANDIDATES_OPEN && (
              <Checkbox
                label={t('service')}
                checked={form.service}
                onChange={(e) => onChange({ service: e.target.checked })}
              />
            )}
          </div>
        </Card>
        <Card as="section" level={2} title={step(2, t('importance'))}>
          <div className="flex flex-col gap-3">
            <CardRadioGroup
              legend={<span className="sr-only">{t('importance')}</span>}
              value={form.kind}
              onValueChange={(kind) => onChange({ kind: kind as typeof form.kind })}
              options={kinds.map((k) => ({
                value: k,
                label: (
                  <>
                    <span className="font-bold">{tm(`kind.${k}`)}</span>
                    <span className="text-meta text-text-2">{tm(`where.${k}`)}</span>
                  </>
                ),
              }))}
            />
            {form.kind === 'act_now' && <Note>{t('actNowIgnoresChoices')}</Note>}
          </div>
        </Card>
        <Card as="section" level={2} title={step(3, t('say'))}>
          <div className="flex flex-col gap-4">
            <Field label={t('titleLabel')}>
              {(control) => (
                <Input
                  {...control}
                  maxLength={TITLE_MAX}
                  required
                  value={form.title}
                  onChange={(e) => onChange({ title: e.target.value })}
                />
              )}
            </Field>
            <Field label={t('bodyLabel')} help={t('letters', { count: form.body.length, max: BODY_MAX })}>
              {(control) => (
                <Textarea
                  {...control}
                  rows={3}
                  maxLength={BODY_MAX}
                  required
                  value={form.body}
                  onChange={(e) => onChange({ body: e.target.value })}
                />
              )}
            </Field>
            <Field label={t('button')}>
              {(control) => (
                <Input
                  {...control}
                  maxLength={BUTTON_MAX}
                  required
                  value={form.button}
                  onChange={(e) => onChange({ button: e.target.value })}
                />
              )}
            </Field>
            <Field label={t('opens')}>
              {(control) => (
                <Select
                  {...control}
                  value={form.target}
                  onChange={(e) => onChange({ target: e.target.value as typeof form.target })}
                >
                  {targetsFor(form.roles).map((k) => (
                    <option key={k} value={k}>
                      {t(`target.${k}`)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
        </Card>
        <Card as="section" level={2} title={step(4, t('when'))}>
          <div className="flex flex-col gap-4">
            <SegmentedControl
              legend={<span className="sr-only">{t('when')}</span>}
              value={form.when}
              onValueChange={(when) => onChange({ when: when as typeof form.when })}
              options={[
                { value: 'now', label: t('now') },
                { value: 'later', label: t('later') },
              ]}
            />
            {form.when === 'later' && (
              <div className="flex flex-wrap gap-4">
                <Field label={t('day')} error={past === 'day' && tm('errors.past_time')}>
                  {(control) => (
                    <Input
                      {...control}
                      type="date"
                      required
                      value={form.day}
                      onChange={(e) => onChange({ day: e.target.value })}
                    />
                  )}
                </Field>
                <Field label={t('time', { zone })} error={past === 'time' && tm('errors.past_time')}>
                  {(control) => (
                    <Input
                      {...control}
                      type="time"
                      required
                      value={form.time}
                      onChange={(e) => onChange({ time: e.target.value })}
                    />
                  )}
                </Field>
              </div>
            )}
          </div>
        </Card>
        <Card as="section">
          <div className="flex flex-col gap-3">
            <output id={audienceId} className="text-body font-bold text-text">
              {count === 0 ? noAudience : t('people', { count, where: tm(`where.${form.kind}`) })}
            </output>
            {missing.length > 0 && (
              <p id={missingId} className="text-meta text-text-2">
                {t('missing', { fields: format.list(missing, { type: 'unit' }) })}
              </p>
            )}
            {tooMany && <Note tone="warn" lead={t('tooMany')} />}
            {view.error && !past && <Note as="output" tone="err" lead={tm(`errors.${view.error}`)} />}
            {view.tested && <Note as="output" tone="ok" lead={t('testSent')} />}
            <ButtonRow
              secondary={
                <Button
                  type="button"
                  variant="secondary"
                  disabled={view.busy || missing.length > 0 || !facts.testOn}
                  aria-describedby={missing.length > 0 ? missingId : undefined}
                  onClick={view.onTest}
                >
                  {t('test')}
                </Button>
              }
              main={
                <Button
                  type="submit"
                  variant="primary"
                  disabled={view.busy || missing.length > 0 || count === 0}
                  aria-describedby={missing.length > 0 ? `${missingId} ${audienceId}` : audienceId}
                >
                  {send}
                </Button>
              }
            />
            {!facts.testOn && <p className="text-meta text-text-2">{t('testOff')}</p>}
          </div>
        </Card>
      </form>
      <Preview view={view} />
      <PreviewConfirmCard
        open={view.confirming}
        onOpenChange={(open) => !open && view.onCancel()}
        title={
          // Only a complete day and time can be confirmed.
          form.when === 'now' || !(form.day && form.time)
            ? t('confirmNow')
            : t('confirmLater', { at: sendTime({ day: form.day, time: form.time }, new Date(0)), zone })
        }
        confirmLabel={send}
        consequence={tooMany && t('askConsequence')}
        pendingLabel={t(tooMany ? 'asking' : 'sending')}
        cancelLabel={t('cancel')}
        closeLabel={t('cancel')}
        errorMessage={tm('errors.failed')}
        onConfirm={view.onConfirm}
        onCancel={view.onCancel}
      >
        <p className="text-body text-text">{t('people', { count, where: tm(`where.${form.kind}`) })}</p>
        <p className="text-body font-bold text-text">{form.title}</p>
        <p className="text-body text-text">{form.body}</p>
      </PreviewConfirmCard>
    </div>
  );
}

/** The bell's own panel, drawn: the header with its count, the row's tile and "Now", and the button (not one here). */
function BellPreview({ title, body, button }: { title: string; body: string; button: string }) {
  const t = useTranslations('ops.messages.compose');
  return (
    <section aria-label={t('place.bell')} className="flex flex-col gap-2">
      <h3 className="text-meta font-bold text-text-2">{t('place.bell')}</h3>
      <div className="overflow-hidden rounded-control border border-border bg-surface">
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <b className="flex-1 text-body text-text">{t('brand')}</b>
          <span aria-hidden="true" className="relative p-2">
            <Bell className="size-5 text-text" />
            <span className="absolute end-0 top-0 grid size-4.5 place-items-center rounded-full bg-err-text text-meta font-bold text-surface">
              {1}
            </span>
          </span>
        </div>
        <div className="flex items-start gap-3 bg-brand-subtle p-4">
          <Tile className="bg-surface">
            <Megaphone className="size-4.5" />
          </Tile>
          <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
            <p className="text-body font-bold break-words text-text">{title}</p>
            <p className="text-body break-words text-text-2">{body}</p>
            <span className={buttonClassName('primary')}>{button}</span>
          </div>
          <span className="text-meta text-text-2">{t('now')}</span>
        </div>
      </div>
    </section>
  );
}

/** What they will see: the bell, the banner for "act now", and the email where the kind has one. */
function Preview({ view }: { view: ComposeView }) {
  const t = useTranslations('ops.messages.compose');
  const { kind, title, body, button } = view.form;
  const shown = { title: title || t('titleLabel'), body: body || t('bodyLabel'), button: button || t('button') };
  const forCandidates = view.form.roles.includes('candidate');
  const forMembers = !forCandidates || view.form.roles.length > 1;
  const places: ('bell' | 'banner' | 'email')[] = forMembers
    ? [
        'bell',
        ...(kind === 'act_now' ? ['banner' as const] : []),
        ...(kind === 'good_to_know' ? [] : ['email' as const]),
      ]
    : [];
  return (
    <Card as="aside" level={2} title={t('preview')}>
      <div className="flex flex-col gap-3">
        {places.includes('bell') && <BellPreview {...shown} />}
        {places.slice(1).map((place) => (
          <section key={place} aria-label={t(`place.${place}`)} className="rounded-control border border-border p-3">
            <h3 className="text-meta font-bold text-text-2">{t(`place.${place}`)}</h3>
            {place === 'email' && <p className="text-meta text-text-2">{t('from')}</p>}
            <p className="text-body font-bold break-words text-text">{shown.title}</p>
            <p className="text-body break-words text-text">{shown.body}</p>
            <p className="text-label font-bold text-action-text">{shown.button}</p>
            {place === 'email' && <p className="text-meta text-text-2">{t('emailReason')}</p>}
          </section>
        ))}
        {forCandidates && (
          // Theirs is a row in their list: no banner, no email and no button.
          <section aria-label={t('place.candidate')} className="rounded-control border border-border p-3">
            <h3 className="text-meta font-bold text-text-2">{t('place.candidate')}</h3>
            <p className="text-body font-bold break-words text-text">{shown.title}</p>
            <p className="text-body break-words text-text">{shown.body}</p>
          </section>
        )}
        {kind === 'needs_you' && forMembers && <p className="text-meta text-text-2">{t('emailChoice')}</p>}
      </div>
    </Card>
  );
}
