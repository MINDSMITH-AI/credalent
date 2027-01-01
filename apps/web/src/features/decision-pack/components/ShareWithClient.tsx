'use client';

import { useFormatter, useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  Accordion,
  Button,
  Card,
  Chip,
  Input,
  Label,
  LockedButton,
  Note,
  PreviewConfirmCard,
  SuccessBanner,
} from '@credalent/ui';
import { useId } from 'react';
import { addressed, linkAccess, shownChoice, type ClientLinks, type ShareView } from '../domain/pack.ts';
import { SentResults } from './EmailResults.tsx';
import { ReasonField } from './ReasonField.tsx';
import { RecipientFields } from './RecipientFields.tsx';

// AIV-P2-013: "Share with client" beside "Preview the client view", and the pack's client links with "Revoke link".
// Deviations: the Pack artboard (docs/01-design/artboards/Pack.dc.html) draws neither; they use the shared
// preview-confirm card and the email's own copy (EPack.dc.html) as its preview.
// AIV-P1-517 deviation: the card asks for "Reason, recorded in the audit log", the share's audit note; no artboard draws it.
// The link's length is the workspace setting (AIV-P1-051), shown, not chosen here: an owner decision (18 Nov 2026).
// AIV-P1-551: the links, their expiry and revocation history and "Revoke link" sit in one "Links and access" section,
// collapsed by default with a badge (LinksAndAccess); a revoked link reads its revocation date. The links made when
// sending is off are shown above it (LinkedOnce), never folded away. No artboard draws the section.
// AIV-P1-218: 1 to 10 people, one fieldset each with "Add another person", the job's hiring owner offered first; one
// link per person, all or nothing.

type PackFacts = {
  job: string;
  count: number;
  competencies: number;
  decided: boolean;
  /** Whose written summary is not ready: the link goes out without it (AIV-P1-801). */
  preparing: string[];
};

/** The trigger and the preview-confirm card: who gets a link, the links' expiry and the email preview. */
export function ShareWithClient({ view, links, pack }: { view: ShareView; links: ClientLinks; pack: PackFacts }) {
  const t = useTranslations('decisionPack.share');
  const format = useFormatter();
  const tEmail = useTranslations('emails.packShared');
  const tAsks = useTranslations(pack.decided ? 'emails.packShared.decided' : 'emails.packShared');
  const count = addressed(view.recipients);
  const { expiresAt } = links;
  const tl = useTranslations('featureLock');
  if (links.locked) return <LockedButton reason={tl('reason')}>{t('open')}</LockedButton>;
  return (
    <PreviewConfirmCard
      title={t('title')}
      trigger={<Button>{t('open')}</Button>}
      open={view.open}
      onOpenChange={view.onOpenChange}
      closeLabel={t('close')}
      consequence={links.outbound ? t('consequence', { count }) : t('consequenceLink', { count })}
      confirmLabel={links.outbound ? t('send') : t('createLink')}
      pendingLabel={t('sending')}
      cancelLabel={t('cancel')}
      errorMessage={view.rawData ? t('rawData') : t('failed')}
      confirmDisabled={!view.reason.trim()}
      onConfirm={view.onConfirm}
      onCancel={() => {}}
    >
      <div className="flex flex-col gap-4">
        <RecipientFields view={view} nameHint={t('clientNameHint')} />
        <ReasonField value={view.reason} onChange={view.onReasonChange} />
        <p className="text-meta text-text-2">{t('expiry', { days: links.days, date: expiresAt })}</p>
        {pack.preparing.length > 0 && (
          <Note>{t('preparing', { names: format.list(pack.preparing, { type: 'conjunction' }) })}</Note>
        )}
        {links.outbound && (
          <Card as="section" tone="inset" aria-label={t('emailPreview')} contentClassName="flex flex-col gap-2">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-meta font-bold text-text-2">{t('emailPreview')}</span>
              <Chip>{t('notSent')}</Chip>
            </span>
            <p className="text-body text-text">
              <span className="text-text-2">{t('subject')}</span> {tAsks('subject', { jobTitle: pack.job })}
            </p>
            <p className="text-body font-bold text-text">{tAsks('heading')}</p>
            <p className="text-body text-text">
              {tAsks('intro', {
                sender: links.sender,
                workspace: links.workspace,
                count: pack.count,
                jobTitle: pack.job,
              })}
            </p>
            <p className="text-body text-text">{tEmail('body', { competencies: pack.competencies })}</p>
            <p className="text-body text-text">{tEmail.markup('expires', { expiresAt, hl: (chunks) => chunks })}</p>
          </Card>
        )}
      </div>
    </PreviewConfirmCard>
  );
}

/** Where the last share went (AIV-P1-785): each address, as the person typed it; never in the address bar or a log. */
export function LinkSent({ view }: { view: ShareView }) {
  const t = useTranslations('decisionPack.share');
  const format = useFormatter();
  // Mounted empty first, so the confirmation is announced when it arrives.
  return (
    <SuccessBanner>
      {view.sentTo &&
        t('sentTo', { count: view.sentTo.length, emails: format.list(view.sentTo, { type: 'conjunction' }) })}
    </SuccessBanner>
  );
}

/** The links made when sending is off here, each shown once to copy (AIV-P1-218); outside "Links and access" so it is seen. */
export function LinkedOnce({ view }: { view: ShareView }) {
  const t = useTranslations('decisionPack.share');
  const linkId = useId();
  if (!view.linked) return null;
  return (
    <Card>
      <div className="flex flex-col gap-3">
        <output className="block text-body text-text">{t('linked', { count: view.linked.length })}</output>
        {view.linked.map((link, i) => (
          <div key={link.url} className="flex flex-col gap-2">
            <Label htmlFor={`${linkId}-${i}`}>{t('copyFor', { client: link.client })}</Label>
            <Input id={`${linkId}-${i}`} readOnly value={link.url} onFocus={(event) => event.target.select()} />
          </div>
        ))}
        <Button className="self-start" onClick={view.onDismissLinked}>
          {t('close')}
        </Button>
      </div>
    </Card>
  );
}

/**
 * "Links and access" (AIV-P1-551): the pack's client links and the results emailed, collapsed by default, its badge the
 * active links and the soonest expiry. Revoking stays here, each behind its own button; nothing about it changed.
 */
export function LinksAndAccess({ view, links }: { view: ShareView; links: ClientLinks }) {
  const t = useTranslations('decisionPack.access');
  const { active, nextExpiry } = linkAccess(links.links);
  return (
    <Accordion
      title={t('title')}
      toggleLabel={t('show')}
      meta={[t('active', { count: active }), ...(nextExpiry ? [t('expires', { date: nextExpiry })] : [])].join(' · ')}
    >
      <ClientLinksList view={view} links={links} />
      {links.results.length > 0 && <SentResults results={links.results} />}
    </Accordion>
  );
}

/** The pack's client links, newest first: who, when, until when, last opened or revoked, and "Revoke link" while active. */
export function ClientLinksList({ view, links }: { view: ShareView; links: ClientLinks }) {
  const t = useTranslations('decisionPack.share');
  return (
    <section aria-label={t('links')} className="flex flex-col gap-3">
      {links.links.length === 0 ? (
        <p className="text-body text-text-2">{t('none')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {links.links.map((link) => (
            <Card
              as="li"
              tone="inset"
              key={link.id}
              contentClassName="flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex flex-col gap-1">
                <span className="text-body text-text">
                  {t('sharedWith', { client: link.clientName, date: link.sharedAt })}
                </span>
                <span className="text-meta text-text-2">
                  {[
                    link.revokedAt ? t('revokedOn', { date: link.revokedAt }) : t('until', { date: link.expiresAt }),
                    link.respondedAt
                      ? t('responded', { date: link.respondedAt })
                      : link.lastOpenedAt
                        ? t('opened', { date: link.lastOpenedAt })
                        : t('notOpened'),
                  ].join(' · ')}
                </span>
              </div>
              <span className="flex items-center gap-3">
                {/* The word carries the state; the chip is neutral ink, so colour adds nothing alone. */}
                <Chip>{t(`state.${link.state}`)}</Chip>
                {link.state === 'active' && (
                  <Button
                    variant="destructive"
                    aria-label={t('revokeFor', { client: link.clientName })}
                    disabled={view.revoking === link.id}
                    onClick={() => view.onRevoke(link.id)}
                  >
                    {t('revoke')}
                  </Button>
                )}
              </span>
            </Card>
          ))}
        </ul>
      )}
      {view.revokeFailed && (
        <p role="alert" className="text-meta text-err-text">
          {t('revokeFailed')}
        </p>
      )}
    </section>
  );
}

/**
 * "Client said: Interview" with the client's feedback (AIV-P2-015), from the newest link the client answered. It informs:
 * the recorded decision is what moves a stage (AGENTS.md 1.5). Deviation: the "will join · suits …" line (AIV-P1-282) is
 * on no artboard.
 */
export function ClientSaid({ links, candidateId }: { links: ClientLinks; candidateId: string }) {
  const t = useTranslations('decisionPack.share');
  const timeZone = useTimeZone();
  const said = links.links
    .filter((l) => l.respondedAt)
    .flatMap((l) => l.responses.filter((r) => r.candidateId === candidateId).map((r) => ({ ...r, link: l })))
    .at(0);
  if (!said) return null;
  return (
    <div className="flex flex-col gap-1 border-t border-border pt-4">
      <span className="text-body font-bold text-text">
        {t('clientSaid', {
          choice: shownChoice(said.choice, said.link.interviewed?.includes(candidateId) ?? false),
        })}
      </span>
      <span className="text-meta text-text-2">
        {t('clientSaidBy', { client: said.link.clientName, date: said.link.respondedAt ?? said.link.sharedAt })}
      </span>
      {said.feedback && <p className="text-body text-text">{said.feedback}</p>}
      {/* AIV-P1-282: "Huda Client will join · suits Tue 9 Dec 10:00–12:00 (Asia/Dubai)". */}
      {said.willJoin && (
        <span className="text-body text-text">
          {[
            t('willJoin', { client: said.link.clientName }),
            ...said.times.map((time) =>
              t('suits', { start: new Date(time.start), end: new Date(time.end), timeZone: zoneLabel(timeZone) }),
            ),
          ].join(' · ')}
        </span>
      )}
    </div>
  );
}
