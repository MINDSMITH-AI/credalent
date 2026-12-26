// Write a message (AIV-P2-190), ported from A-NotifyNew.dc.html. Deviations:
// - No phone option or preview (phone is AIV-P2-195) and no Arabic ("Also in Arabic. Drafted for you" left out).
// - "Ask Rania to approve" is not built: over 500 people the send is refused (a second operator's OK is AIV-P2-200).
// - "Is it service news?" is drawn nowhere: candidates get service news only (ADR-028 point 8), and only with "all".
// - "Opens" is a fixed list of app pages, and "A page in the app" and "Help and support" are two of them.
// - "Choose from a list" is offered only to a role that may see workspaces.
import { useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  AUDIENCE_ROLES,
  BODY_MAX,
  BUTTON_MAX,
  NOTIFICATION_KINDS,
  SCOPES,
  TARGET_KEYS,
  TITLE_MAX,
} from '@credalent/notifications';
import {
  Button,
  Card,
  Checkbox,
  Field,
  Input,
  Note,
  Pager,
  PreviewConfirmCard,
  RadioGroup,
  Select,
  Textarea,
} from '@credalent/ui';
import { useState } from 'react';
import { needsSecondPerson, type ComposeFacts, type ComposeView } from '../domain/messages.ts';

const PAGE = 10;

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

export function ComposeMessage({ facts, view }: { facts: ComposeFacts; view: ComposeView }) {
  const t = useTranslations('ops.messages.compose');
  const tm = useTranslations('ops.messages');
  const { form, count, onChange } = view;
  const zone = zoneLabel('Asia/Dubai');
  const tooMany = needsSecondPerson(count);
  const roleCount = (role: (typeof AUDIENCE_ROLES)[number]) =>
    role === 'candidate' ? facts.candidates : facts.workspaces.reduce((sum, w) => sum + w[role], 0);
  const scopes = SCOPES.filter((s) => (s === 'chosen' ? facts.names : s === 'problem' ? facts.problems.length : true));
  const kinds = NOTIFICATION_KINDS.filter((k) => k !== 'act_now' || facts.mayActNow);
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <form
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          view.onReview();
        }}
      >
        <Card as="section" level={2} title={t('who')}>
          <div className="flex flex-col gap-4">
            <fieldset className="flex flex-col">
              <legend className="sr-only">{t('who')}</legend>
              {AUDIENCE_ROLES.map((role) => (
                <Checkbox
                  key={role}
                  label={t('roleCount', { role: tm(`role.${role}`), count: roleCount(role) })}
                  checked={form.roles.includes(role)}
                  onChange={(e) =>
                    onChange({
                      roles: e.target.checked ? [...form.roles, role] : form.roles.filter((r) => r !== role),
                    })
                  }
                />
              ))}
            </fieldset>
            <RadioGroup
              legend={t('workspaces')}
              value={form.scope}
              onValueChange={(scope) => onChange({ scope: scope as typeof form.scope })}
              options={scopes.map((s) => ({ value: s, label: tm(`scope.${s}`) }))}
            />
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
            <Checkbox
              label={t('service')}
              checked={form.service}
              onChange={(e) => onChange({ service: e.target.checked })}
            />
            {form.roles.includes('candidate') && (!form.service || form.scope !== 'all') && (
              <Note>{t('candidatesLeftOut')}</Note>
            )}
          </div>
        </Card>
        <Card as="section" level={2} title={t('importance')}>
          <RadioGroup
            legend={<span className="sr-only">{t('importance')}</span>}
            value={form.kind}
            onValueChange={(kind) => onChange({ kind: kind as typeof form.kind })}
            options={kinds.map((k) => ({ value: k, label: `${tm(`kind.${k}`)}: ${tm(`where.${k}`)}` }))}
          />
        </Card>
        <Card as="section" level={2} title={t('say')}>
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
                  {TARGET_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {t(`target.${k}`)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
        </Card>
        <Card as="section" level={2} title={t('when')}>
          <div className="flex flex-col gap-4">
            <RadioGroup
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
                <Field label={t('day')}>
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
                <Field label={t('time', { zone })}>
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
            <output className="text-body font-bold text-text">
              {count === 0 ? t('chooseFirst') : t('people', { count, where: tm(`where.${form.kind}`) })}
            </output>
            {tooMany && <Note tone="warn" lead={t('tooMany')} />}
            {view.error && <Note as="output" tone="err" lead={tm(`errors.${view.error}`)} />}
            {view.tested && <Note as="output" tone="ok" lead={t('testSent')} />}
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                variant="secondary"
                disabled={view.busy || !view.complete || !facts.testOn}
                onClick={view.onTest}
              >
                {t('test')}
              </Button>
              <Button type="submit" variant="primary" disabled={view.busy || !view.complete || count === 0 || tooMany}>
                {form.when === 'now' ? t('sendNow') : t('planIt')}
              </Button>
            </div>
            {!facts.testOn && <p className="text-meta text-text-2">{t('testOff')}</p>}
          </div>
        </Card>
      </form>
      <Preview view={view} />
      <PreviewConfirmCard
        open={view.confirming}
        onOpenChange={(open) => !open && view.onCancel()}
        title={form.when === 'now' ? t('confirmNow') : t('confirmLater', { day: form.day, time: form.time, zone })}
        confirmLabel={form.when === 'now' ? t('sendNow') : t('planIt')}
        pendingLabel={t('sending')}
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

/** What they will see: the bell, the banner for "act now", and the email where the kind has one. */
function Preview({ view }: { view: ComposeView }) {
  const t = useTranslations('ops.messages.compose');
  const { kind, title, body, button } = view.form;
  const shown = { title: title || t('titleLabel'), body: body || t('bodyLabel'), button: button || t('button') };
  const places = [
    'bell',
    ...(kind === 'act_now' ? ['banner' as const] : []),
    ...(kind === 'good_to_know' ? [] : ['email' as const]),
  ] as ('bell' | 'banner' | 'email')[];
  return (
    <Card as="aside" level={2} title={t('preview')}>
      <div className="flex flex-col gap-3">
        {places.map((place) => (
          <section key={place} aria-label={t(`place.${place}`)} className="rounded-control border border-border p-3">
            <h3 className="text-meta font-bold text-text-2">{t(`place.${place}`)}</h3>
            {place === 'email' && <p className="text-meta text-text-2">{t('from')}</p>}
            <p className="text-body font-bold break-words text-text">{shown.title}</p>
            <p className="text-body break-words text-text">{shown.body}</p>
            <p className="text-label font-bold text-action-text">{shown.button}</p>
          </section>
        ))}
        {kind !== 'act_now' && kind !== 'good_to_know' && <p className="text-meta text-text-2">{t('emailChoice')}</p>}
      </div>
    </Card>
  );
}
