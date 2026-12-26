'use client';

import { STUCK, SUBJECTS, type Stuck, type Subject } from '@credalent/support';
import { defaultLocale, formatDateTime, zoneLabel } from '@credalent/i18n';
import { useTimeZone, useTranslations } from '@credalent/i18n/react';
import {
  Breadcrumb,
  Button,
  buttonClassName,
  Card,
  CardRadioGroup,
  Field,
  Input,
  Note,
  PageHeader,
  Textarea,
} from '@credalent/ui';
import { Bug, CircleHelp, Lightbulb, Send, ShieldCheck, User, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { SUPPORT_ZONE, type FollowView, type KnownProblem, type NewRequestView } from '../domain/help.ts';

// AIV-P2-185: docs/01-design/artboards/R-HelpNew.dc.html. Deviations:
// - no picture upload (the ticket);
// - "We already know about this" shows for the chosen subject, not guessed from the title, is not the assistant's violet
//   (a person wrote it), and "Follow it" stays on the form and says "We will tell you" (AIV-P2-189);
// - the line not to type names, contact details or scores sits above "What happened?" (ADR-028 point 5);
// - "The page you were on" is the path that is sent, not a page title; the job line says only that it goes;
// - "What we never see" leaves out "we ask you first": support access is AIV-P5-060;
// - "What happens next" gives the support time, not a clock time, and no bell or email yet: AIV-P2-183.

const icons: Record<Subject, LucideIcon> = { broken: Bug, question: CircleHelp, account: User, idea: Lightbulb };

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border pt-2.5">
      <dt className="text-text-2">{label}</dt>
      <dd className="min-w-0 text-end font-bold wrap-anywhere text-text">{children}</dd>
    </div>
  );
}

type Props = { view: NewRequestView; problems: KnownProblem[]; follow: FollowView };

export function NewRequestForm({ view, problems, follow }: Props) {
  const t = useTranslations('help');
  const tb = useTranslations('breadcrumb');
  const zone = useTimeZone();
  const { context } = view;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumb={
          <Breadcrumb
            label={tb('label')}
            items={[
              <Link key="help" href="/app/help">
                {t('title')}
              </Link>,
              t('new.crumb'),
            ]}
          />
        }
        title={t('new.title')}
        description={t('new.lead')}
      />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <form
          noValidate
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            view.onSubmit();
          }}
        >
          <Card contentClassName="flex flex-col gap-5">
            <CardRadioGroup
              legend={t('new.subject')}
              className="[&>div]:sm:grid-cols-4"
              value={view.subject}
              onValueChange={view.onSubject}
              options={SUBJECTS.map((value) => {
                const Icon = icons[value];
                return {
                  value,
                  label: (
                    <>
                      <Icon aria-hidden="true" className="size-5" />
                      {t(`subject.${value}`)}
                    </>
                  ),
                };
              })}
            />
            <Field label={t('new.titleField')} error={view.errors.title && t('new.errors.title')}>
              {(control) => <Input {...control} {...view.title} maxLength={200} autoComplete="off" />}
            </Field>
            {problems
              .filter((problem) => problem.subject === view.subject)
              .map((problem) => (
                <Note key={problem.id} as="output" lead={t('problem.known')}>
                  <span className="block wrap-anywhere">
                    {t('problem.knownBody', { title: problem.title, at: problem.startedAt, zone: zoneLabel(zone) })}
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    size="compact"
                    className="mt-2"
                    aria-disabled={follow.following(problem) || follow.pending}
                    onClick={() => !follow.following(problem) && follow.onFollow(problem.id)}
                  >
                    {t(follow.following(problem) ? 'problem.following' : 'problem.follow')}
                  </Button>
                </Note>
              ))}
            {follow.failed && (
              <p role="alert" className="text-body font-bold text-err-text">
                {t('problem.failed')}
              </p>
            )}
            <Note>{t('new.doNotType')}</Note>
            <Field label={t('new.textField')} error={view.errors.text && t('new.errors.text')}>
              {(control) => <Textarea {...control} {...view.text} maxLength={5000} rows={5} />}
            </Field>
          </Card>
          <Card>
            <CardRadioGroup
              legend={t('new.stuck')}
              className="[&>div]:grid-cols-1 [&>div]:sm:grid-cols-3"
              value={view.stuck}
              onValueChange={view.onStuck}
              options={STUCK.map((value: Stuck) => ({
                value,
                label: (
                  <>
                    <span>{t(`stuck.${value}.label`)}</span>
                    <span className="text-meta font-normal text-text-3">{t(`stuck.${value}.answer`)}</span>
                  </>
                ),
              }))}
            />
          </Card>
          {view.failed && (
            <p role="alert" className="text-body font-bold text-err-text">
              {t('new.failed')}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Link href="/app/help" className={buttonClassName('ghost')}>
              {t('cancel')}
            </Link>
            <Button type="submit" variant="primary" disabled={view.pending}>
              <Send aria-hidden="true" className="size-4" />
              {view.failed ? t('new.retry') : t('new.send')}
            </Button>
          </div>
        </form>
        <div className="flex flex-col gap-5">
          <Card title={t('added.title')} level={2}>
            <dl className="flex flex-col gap-2.5 text-label">
              <Row label={t('added.page')}>{context?.page ?? t('added.none')}</Row>
              {context?.jobId && <Row label={t('added.job')}>{t('added.jobOfPage')}</Row>}
              <Row label={t('added.browser')}>{context?.browser ?? t('added.none')}</Row>
              <Row label={t('added.time')}>
                {context?.time ? formatDateTime(new Date(context.time), defaultLocale, zone) : t('added.none')}
              </Row>
              <Row label={t('added.error')}>{context?.errorReference ?? t('added.none')}</Row>
            </dl>
          </Card>
          <Card title={t('never.title')} level={2}>
            <p className="flex gap-3 text-body text-text-2">
              <ShieldCheck aria-hidden="true" className="size-5 shrink-0 text-ok-text" />
              {t('never.body')}
            </p>
          </Card>
          <Card title={t('next.title')} level={2} contentClassName="flex flex-col gap-2">
            <p className="text-body font-bold text-text">{t(`next.${view.stuck}`)}</p>
            <p className="text-meta text-text-3">{t('next.where', { zone: zoneLabel(SUPPORT_ZONE) })}</p>
          </Card>
        </div>
      </div>
    </div>
  );
}
