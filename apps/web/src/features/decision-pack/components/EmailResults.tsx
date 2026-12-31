'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { PackResultsData } from '@credalent/notifications';
import { Button, Card, Chip, ClockIcon, PreviewConfirmCard } from '@credalent/ui';
import { addressed, type ClientLinks } from '../domain/pack.ts';
import type { ResultsError, ResultsView, SentResult } from '../domain/resultsReport.ts';
import { EmailPreview } from './EmailPreview.tsx';
import { RecipientFields } from './RecipientFields.tsx';

// AIV-P1-306: "Email the results" on the pack, its preview, and the results emailed so far. Deviations: no artboard draws
// any of it (Pack.dc.html, EPack.dc.html); it uses the shared preview-confirm card and the recipient rows of "Share pack".
// The preview draws the report's own text in the product's type, not the email's HTML; the layout's lines around it are
// the sender and where replies go. An email still queued reads "Sending", so "Sent" is never shown before it left.
// AIV-P1-551: where email leaves and the email could be rendered, the preview is the email itself as it leaves, in the
// agency's branding (EmailPreview.tsx), in place of the report drawn in the product's type.

/** The trigger and the preview-confirm card: who gets it, the exact email, and that it cannot be taken back. */
export function EmailResults({ view, links }: { view: ResultsView; links: ClientLinks }) {
  const t = useTranslations('decisionPack.results');
  const tShare = useTranslations('decisionPack.share');
  const tLayout = useTranslations('emails.layout');
  const { outbound } = links;
  const { preview } = view;
  const wording = (error: ResultsError) => (error === 'rawData' || error === 'failed' ? tShare(error) : t(error));
  return (
    <PreviewConfirmCard
      title={outbound ? t('title') : t('titleOff')}
      trigger={<Button>{outbound ? t('open') : t('openOff')}</Button>}
      open={view.open}
      onOpenChange={view.onOpenChange}
      closeLabel={tShare('close')}
      // Each outcome is beside the buttons, not in the report: it is seen wherever a long report is scrolled to.
      consequence={
        <>
          {outbound ? (
            <>
              {t('consequence', { count: addressed(view.recipients) })}{' '}
              <strong className="text-text">{t('unsend')}</strong>
            </>
          ) : (
            t('consequenceOff')
          )}
          {view.error === 'changed' && (
            <span role="alert" className="mt-2 block text-err-text">
              {t('changed')}
            </span>
          )}
          {/* Beside any later preview too; the card's own message says it right after the send. */}
          {view.unconfirmed && view.error !== 'unconfirmed' && (
            <span role="alert" className="mt-2 block text-err-text">
              {t('unconfirmedEarlier')}
            </span>
          )}
          {/* Always there, so a screen reader hears the copy's outcome. */}
          {!outbound && <output className="block text-text">{view.copied === 'copied' && t('copied')}</output>}
          {view.copied === 'failed' && (
            <span role="alert" className="mt-2 block text-err-text">
              {t('copyFailed')}
            </span>
          )}
        </>
      }
      confirmLabel={outbound ? t('send') : t('copy')}
      pendingLabel={outbound ? tShare('sending') : t('copying')}
      confirmDisabled={preview.status !== 'ready'}
      cancelLabel={tShare('cancel')}
      errorMessage={wording(view.error ?? 'failed')}
      onConfirm={view.onConfirm}
      onCancel={() => undefined}
    >
      <div className="flex flex-col gap-4">
        {outbound && <RecipientFields view={view} nameHint={t('nameHint')} />}
        {preview.status === 'loading' ? (
          <output className="block text-body text-text-2">{t('loading')}</output>
        ) : preview.status === 'error' ? (
          <p role="alert" className="text-body text-err-text">
            {wording(preview.error)}
          </p>
        ) : outbound && preview.email ? (
          <EmailPreview
            email={{ status: 'ready', email: preview.email }}
            to={view.recipients.map((r) => r.email.trim()).filter(Boolean)}
          />
        ) : (
          <Card
            as="section"
            tone="inset"
            aria-label={outbound ? t('email') : t('report')}
            contentClassName="flex flex-col gap-3 text-body text-text"
          >
            {outbound && (
              <>
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-meta font-bold text-text-2">{t('email')}</span>
                  <Chip>{tShare('notSent')}</Chip>
                </span>
                <p>
                  <span className="text-text-2">{tShare('subject')}</span> {preview.report.title}
                </p>
                <p className="text-meta text-text-2">
                  {tLayout('sentBy', { sender: links.sender, workspace: links.workspace })}
                </p>
              </>
            )}
            <Report report={preview.report} />
            {outbound && <p className="text-meta text-text-2">{tLayout('repliesGoTo', { name: links.sender })}</p>}
          </Card>
        )}
      </div>
    </PreviewConfirmCard>
  );
}

/** Every line of the report, in its order: the same strings the email's two bodies and the copied text hold. */
function Report({ report }: { report: PackResultsData }) {
  return (
    <>
      <div>
        <h3 className="font-display text-card text-text">{report.title}</h3>
        <p>{report.recorded}</p>
      </div>
      {report.people.map((person, i) => (
        // Two people may share a name, and people are never reordered.
        <section key={i} aria-label={person.name} className="flex flex-col gap-2 border-t border-border pt-3">
          <div>
            <h4 className="text-body font-bold text-text">{person.name}</h4>
            <p className="font-bold">{person.decision}</p>
            {person.scores.map((line) => (
              <p key={line} className="tabular-nums">
                {line}
              </p>
            ))}
          </div>
          {person.sections.map((s) => (
            <div key={s.title}>
              <h5 className="text-meta font-bold text-text-2">{s.title}</h5>
              <ul className="flex list-disc flex-col gap-1 ps-5">
                {s.items.map((item, n) => (
                  <li key={n}>
                    {item.text}
                    {item.source && <span className="block text-meta text-text-2">{item.source}</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      ))}
      <div className="border-t border-border pt-3">
        {report.closing.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
    </>
  );
}

/** The results emailed from this pack, newest first: to whom, when, and whether it arrived. */
export function SentResults({ results }: { results: SentResult[] }) {
  const t = useTranslations('decisionPack.results');
  return (
    <section aria-labelledby="results-sent" className="flex flex-col gap-3">
      <h3 id="results-sent" className="font-display text-card text-text">
        {t('sent')}
      </h3>
      <ul className="flex flex-col gap-2">
        {results.map((r) => (
          <Card
            as="li"
            tone="inset"
            key={r.id}
            contentClassName="flex flex-wrap items-center justify-between gap-3 text-body text-text"
          >
            {t('sentTo', { name: r.name, date: r.at })}
            {r.status === 'notDelivered' ? (
              <Chip tone="warn" icon={<ClockIcon />}>
                {t('status.notDelivered')}
              </Chip>
            ) : (
              <Chip>{t(`status.${r.status}`)}</Chip>
            )}
          </Card>
        ))}
      </ul>
    </section>
  );
}
