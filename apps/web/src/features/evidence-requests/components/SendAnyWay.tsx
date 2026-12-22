'use client';
// AIV-P2-163 (send any way): one person's request goes by Credalent's email, or by a link the recruiter copies or shares
// on WhatsApp and then confirms with "I sent it". The text copied and shared is one generic line and the link: a share
// address carries its text in the query string, so it names no one (AGENTS.md 1.2).
// Deviations from the artboards (R-EvidenceRequest.dc.html, Candidate.dc.html; EEvidence.dc.html draws the email only):
// - "Copy link", "Share on WhatsApp", the link step with "I sent it", and "Not sent" with "Try again" are not drawn (the
//   ticket's "Deviations (not drawn)"); they use the shared Button, Input, Textarea and PreviewConfirmCard;
// - the confirm keeps the artboard's "Send request" (by email, as the consequence line says), not the ticket's "Send
//   email";
// - "Share on WhatsApp" in the preview first makes the link and shows the link step, whose "Share on WhatsApp" link
//   opens WhatsApp: a window opened after the server answers is often blocked as a pop-up.

import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  buttonClassName,
  Dialog,
  DialogFooter,
  Input,
  Label,
  PreviewConfirmCard,
  Textarea,
} from '@credalent/ui';
import { Copy, Share2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { whatsAppUrl, type RequestPreviewView } from '../domain/request.ts';

/** "Copy link" and "Share on WhatsApp" beside the preview's confirm, for one person; why Credalent cannot email it. */
export function SendAnyWay({ view, disabled }: { view: RequestPreviewView; disabled: boolean }) {
  const t = useTranslations('evidenceRequests');
  const [pending, setPending] = useState<'copy' | 'whatsapp' | null>(null);
  const start = async (how: 'copy' | 'whatsapp') => {
    if (pending) return;
    setPending(how);
    // A refusal is shown below (`shareError`); the preview stays as it was.
    await view.onShareLink(how).catch(() => {});
    setPending(null);
  };
  const label = (how: 'copy' | 'whatsapp', text: string) => (pending === how ? t('share.making') : text);
  return (
    <>
      {/* Without email the confirm itself is "Copy link". */}
      {view.canSend && (
        <Button disabled={disabled} aria-busy={pending === 'copy' || undefined} onClick={() => void start('copy')}>
          <Copy aria-hidden="true" className="size-4" />
          {label('copy', t('share.copyLink'))}
        </Button>
      )}
      <Button
        disabled={disabled}
        aria-busy={pending === 'whatsapp' || undefined}
        aria-label={pending === 'whatsapp' ? undefined : t('share.whatsApp')}
        onClick={() => void start('whatsapp')}
      >
        <Share2 aria-hidden="true" className="size-4" />
        {label('whatsapp', t('share.whatsAppShort'))}
      </Button>
    </>
  );
}

/** Why Credalent cannot email one person's request, and why the last link was not made; empty otherwise. */
export function SendAnyWayNotes({ view }: { view: RequestPreviewView }) {
  const t = useTranslations('evidenceRequests');
  return (
    <>
      {view.linkReason && <p className="mt-3 text-body font-bold">{t(`link.why.${view.linkReason}`)}</p>}
      {/* Mounted empty with the card: a status region that mounts with its text in it is often not announced. */}
      <output className="mt-2 block text-meta text-err-text">
        {view.shareError && t(`share.failed.${view.shareError}`)}
      </output>
    </>
  );
}

/** The link to send, with "I sent it": only that sends the request (AIV-P2-163); Back leaves it a draft. */
export function ShareLinkStep({ view }: { view: RequestPreviewView }) {
  const t = useTranslations('evidenceRequests');
  const name = view.people[0]?.name ?? t('unnamed');
  if (!view.link) return null;
  return (
    <PreviewConfirmCard
      open
      onOpenChange={() => {}}
      closeLabel={t('link.close')}
      title={t('share.title', { name })}
      consequence={t('share.consequence')}
      confirmLabel={t('share.sentIt')}
      pendingLabel={t('share.saving')}
      cancelLabel={t('share.back')}
      errorMessage={
        view.sendError === null || view.sendError === 'failed'
          ? t('failed')
          : t(`sendRefused.${view.sendError}`, {
              named: view.refusedName ? 'yes' : 'no',
              name: view.refusedName ?? '',
            })
      }
      onConfirm={view.onSentIt}
      onCancel={view.onBack}
    >
      <ShareLinkFields view={view} link={view.link} />
      {/* Only the link's hash is kept: a new one makes this one stop working, even if it was sent already. */}
      <p className="mt-3 text-meta text-text-2">{t('share.replaces')}</p>
      <p className="mt-3 text-meta text-text-2">
        {!view.canSend
          ? t('share.remindNone')
          : view.followUp && view.policy.maxCount > 0
            ? t('share.remindEmail', { days: view.policy.afterDays, max: view.policy.maxCount })
            : t('share.remindOff')}
      </p>
    </PreviewConfirmCard>
  );
}

/** A new link after "Make a new link", shown once (AIV-P1-204): the person sends it; Credalent emailed nothing. */
export function NewLinkPanel({ view }: { view: RequestPreviewView }) {
  const t = useTranslations('evidenceRequests');
  const name = view.people[0]?.name ?? t('unnamed');
  // shortcut: opened by the Confirm its own mount replaces, so on close focus falls to the page, not to "Request
  // evidence"; pass the page's opener as onCloseAutoFocus if keyboard users report it.
  if (!view.link) return null;
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && view.onCancel()}
      title={t('link.title', { name })}
      closeLabel={t('link.close')}
    >
      <p className="text-body">{t('link.once', { name })}</p>
      <ShareLinkFields view={view} link={view.link} />
      <DialogFooter>
        <Button onClick={view.onCancel}>{t('link.close')}</Button>
      </DialogFooter>
    </Dialog>
  );
}

/** The link, the generic text sent with it, its copy and WhatsApp share, and the "Copied" line. */
function ShareLinkFields({ view, link }: { view: RequestPreviewView; link: NonNullable<RequestPreviewView['link']> }) {
  const t = useTranslations('evidenceRequests');
  const linkId = useId();
  const textId = useId();
  const whatsApp = useRef<HTMLAnchorElement>(null);
  // Chosen from "Share on WhatsApp": its link is the next step, so it has focus.
  useEffect(() => {
    if (link.how === 'whatsapp') whatsApp.current?.focus();
  }, [link.how]);
  return (
    <div className="mt-3 flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={linkId}>{t('link.linkLabel')}</Label>
        <Input id={linkId} readOnly value={link.url} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={textId}>{t('share.textLabel')}</Label>
        <Textarea id={textId} readOnly rows={3} value={link.text} />
        <span className="text-meta text-text-2">{t('share.noName')}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button aria-label={t('share.copyText')} onClick={() => void view.onCopy()}>
          {t('link.copy')}
        </Button>
        <a
          ref={whatsApp}
          href={whatsAppUrl(link.text)}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonClassName()}
        >
          {t('share.whatsApp')}
        </a>
      </div>
      {/* Mounted empty with the panel: a status region that mounts with its text in it is often not announced. */}
      <output className="block text-meta text-text-2">{view.copied && t(`link.copied.${view.copied}`)}</output>
    </div>
  );
}
