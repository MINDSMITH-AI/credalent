import { fillWords } from '@credalent/notifications';
import { useFormatter, useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { Button, buttonClassName, Card, Empty, IconButton, Note, PageHeader, FilterTabs, Tile } from '@credalent/ui';
import { Calendar, Check, GitBranch, Mail, MessageCircle } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  inTab,
  type EmailChoices,
  type NotificationItem,
  type NotificationsModel,
  type QuestionModel,
  type Tab,
} from '../domain/notifications.ts';
import { EmailSettings } from './EmailSettings.tsx';
import { QuestionBox } from './QuestionBox.tsx';

// Candidate notifications (AIV-P2-193, AIV-P2-194): C-Notify.dc.html, and the open half of M-Notify.dc.html.
// Deviations:
// - no card rows ("Your proof was accepted … new ray", "Three people opened your card", "See my card"): the card is not
//   built;
// - no "Phone" column and no locked-phone screen: phone messages are AIV-P2-195;
// - the third tab is "Good to know" on a phone too (the phone artboard says "Other");
// - "Interview times" email is ticked and cannot be turned off, and "Something is asked of you" stops reminders only:
//   the first ask must never be lost. Each says so in a line of its own, which the artboard does not draw;
// - an interview row names no interviewer (the candidate site is never told who), and no company is named beyond the
//   job's public descriptor;
// - only the first "Needs you" action is primary (DESIGN.md: one primary per view); the artboard fills both;
// - no highlighted "new" dot colour of its own: a new row has the brand tint and the word "New" (never colour alone);
// - "Need help?" names the days a person answers, not "usually the same day": no answer time is measured (AGENTS.md 1.7);
// - the phone screen's close (X) is not drawn: the site header, with its menu, stays on every page;
// - "We answered your question" with the question and the answer in the row, and the "Sent" line: the artboard draws no
//   answer (AIV-P2-194).

export type NotificationsProps = {
  items: NotificationItem[];
  choices: EmailChoices;
  now: Date;
  model: NotificationsModel;
  question: QuestionModel;
};

export function Notifications({ items, choices, now, model, question }: NotificationsProps) {
  const t = useTranslations('candidate.notifications');
  const shown = items.filter((item) => inTab(model.tab, item));
  const needsYou = items.filter((item) => item.needsYou).length;
  // One primary per view: the first action asked of the candidate.
  const primary = shown.find((item) => item.needsYou)?.id;
  const tabs = [
    { value: 'all', label: t('tabs.all') },
    { value: 'needsYou', label: t('tabs.needsYou'), count: needsYou },
    { value: 'goodToKnow', label: t('tabs.goodToKnow') },
  ];
  return (
    <div className="flex flex-col gap-7">
      <PageHeader
        title={t('title')}
        description={t('subtitle')}
        actions={
          <Button variant="secondary" onClick={model.onMarkAll} disabled={model.pending}>
            {t('markAll')}
          </Button>
        }
      />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card as="section" flush aria-label={t('title')}>
          <div className="px-5 pt-3">
            <FilterTabs label={t('show')} tabs={tabs} value={model.tab} onValueChange={(v) => model.setTab(v as Tab)} />
          </div>
          {model.failed && <Note tone="err" lead={t('failed')} className="mx-5 mt-3" />}
          {(['needsYou', 'goodToKnow'] as const).map((group) => {
            const rows = shown.filter((item) => item.needsYou === (group === 'needsYou'));
            return (
              rows.length > 0 && (
                <section key={group} aria-labelledby={`group-${group}`}>
                  <h2 id={`group-${group}`} className="border-t border-border px-5 pt-3.5 pb-2 text-label text-text-2">
                    {t(`tabs.${group}`)}
                  </h2>
                  <ul>
                    {rows.map((item) => (
                      <Row key={item.id} item={item} now={now} primary={item.id === primary} model={model} />
                    ))}
                  </ul>
                </section>
              )
            );
          })}
          {shown.length === 0 && (
            <Empty
              level={2}
              tile={
                <Tile tone="ok">
                  <Check aria-hidden="true" className="size-4.5" />
                </Tile>
              }
              title={t('empty.title')}
            >
              {t('empty.body')}
            </Empty>
          )}
          <output className="block empty:hidden">
            {model.cleared && (
              <span className="mx-5 my-3 flex items-center justify-between gap-3 rounded-control bg-panel px-3.5 py-1 text-on-panel">
                {t('cleared')}
                <button
                  type="button"
                  onClick={() => model.onUndo()}
                  className="inline-flex min-h-11 cursor-pointer items-center px-1.5 font-bold underline"
                >
                  {t('undo')}
                </button>
              </span>
            )}
          </output>
        </Card>
        <div className="flex flex-col gap-5">
          <EmailSettings choices={choices} model={model} />
          <QuestionBox model={question} />
        </div>
      </div>
    </div>
  );
}

const ICONS = {
  received: Mail,
  proof_asked: GitBranch,
  interview: Calendar,
  news: Mail,
  answer: MessageCircle,
  message: Mail,
};

type RowProps = { item: NotificationItem; now: Date; primary: boolean; model: NotificationsModel };

function Row({ item, now, primary, model }: RowProps) {
  const t = useTranslations('candidate.notifications');
  const format = useFormatter();
  const zone = zoneLabel(useTimeZone());
  const Icon = ICONS[item.subject];
  const { title: own, detail, action } = words(item, t, format, zone);
  const title = item.words ? fillWords(item.words, { job: item.jobTitle }) : own;
  return (
    <li
      className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3.5 border-t border-border px-5 py-4 ${item.isNew ? 'bg-brand-subtle' : ''}`}
    >
      <Tile tone={item.subject === 'proof_asked' ? 'warn' : 'brand'}>
        <Icon aria-hidden="true" className="size-4.5" />
      </Tile>
      <div className="min-w-0">
        <p className="font-bold">
          {item.isNew && <span className="me-1.5 text-meta text-brand-text">{t('new')}</span>}
          {title}
        </p>
        <div className="text-meta text-text-2">{detail}</div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
          {action && (
            <Link
              href={action.href as Route}
              aria-label={action.name}
              className={buttonClassName(primary ? 'primary' : 'secondary')}
            >
              {action.label}
            </Link>
          )}
          <span className="text-meta text-text-3">{format.relativeTime(item.updatedAt, now)}</span>
        </div>
      </div>
      <IconButton
        variant="ghost"
        label={t('clear')}
        aria-label={t('clearRow', { title })}
        icon={<Check aria-hidden="true" className="size-4" />}
        onClick={() => model.onClear(item.id)}
        disabled={model.pending}
      />
    </li>
  );
}

type Words = { title: string; detail: ReactNode; action?: { label: string; name: string; href: string } };

/** A row's words, built from what the job says now (ADR-028 point 5): the row itself stores ids and times only. */
function words(
  item: NotificationItem,
  t: ReturnType<typeof useTranslations<'candidate.notifications'>>,
  format: ReturnType<typeof useFormatter>,
  zone: string,
): Words {
  const job = item.company ? t('jobAt', { title: item.jobTitle, company: item.company }) : item.jobTitle;
  const link = (label: string, href: string) => ({ label, name: t('actionFor', { action: label, title: job }), href });
  switch (item.subject) {
    case 'message':
      return { title: item.message?.title ?? '', detail: item.message?.body ?? '' };
    case 'received':
      return { title: t('received'), detail: `${job}.`, action: link(t('open'), '/candidates/me') };
    case 'news':
      return { title: t('news'), detail: `${job}.`, action: link(t('open'), '/candidates/me') };
    case 'proof_asked':
      return {
        title: t('proof.title', { company: item.company ?? t('proof.company'), count: item.count }),
        detail: item.names.length
          ? t('proof.named', { names: format.list(item.names, { type: 'conjunction' }), title: item.jobTitle })
          : t('proof.plain', { title: item.jobTitle }),
        action: link(t('proof.share'), `/candidates/me/requests/${item.requestId}`),
      };
    case 'interview': {
      const at = item.time ?? item.updatedAt;
      const time = format.dateTime(at, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
      return {
        title: t(item.moved ? 'interview.moved' : 'interview.booked', { time }),
        detail: t('interview.detail', {
          date: format.dateTime(at, { weekday: 'long', day: 'numeric', month: 'long' }),
          title: job,
          zone,
        }),
        action: link(t('interview.see'), '/candidates/me'),
      };
    }
    case 'answer':
      return {
        title: t('answer.title'),
        detail: (
          <>
            <p className="whitespace-pre-line">{t('answer.asked', { text: item.question ?? t('answer.removed') })}</p>
            {item.answers.map((answer, i) => (
              // Answers are appended only, so their place is their key.
              <p key={i} className="mt-1.5 text-body whitespace-pre-line text-text">
                {answer ?? t('answer.removed')}
              </p>
            ))}
          </>
        ),
      };
  }
}
