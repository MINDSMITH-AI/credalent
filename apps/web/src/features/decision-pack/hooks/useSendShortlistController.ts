import type { FeatureLock } from '@/features/shell/domain/featureLock.ts';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { usePending } from '@/features/pending';
import { NOTE_MAX, RECIPIENTS_MAX } from '../domain/pack.ts';
import { defaultTicks, recipientErrors, type SendPage, type SendResult, type SendView } from '../domain/send.ts';
import * as revoke from '../services/clientShare.ts';
import { copyWhenReady } from '../services/clipboard.ts';
import * as send from '../services/sendShortlist.ts';

/**
 * The send page's controller (AIV-P1-268): ticks start on everyone suggested "Interview", the job's hiring owner is the
 * first recipient, the first answer-by day is chosen and the reminder is on where email leaves. Every tick and field is a
 * draft; "Send" is the only thing that shares. A failed send keeps what was typed and says nothing was sent.
 */
export function useSendShortlistController(
  page: SendPage,
  services: Pick<typeof send, 'sendShortlist' | 'undoSend' | 'previewShortlistEmail'> &
    Pick<typeof revoke, 'revokeClientLink' | 'reissueClientLink'> & { copy?: (text: string) => Promise<void> } = {
    ...send,
    ...revoke,
  },
  now: () => number = Date.now,
): SendView {
  const router = useRouter();
  const [showSent, setShowSent] = useState(page.sent !== null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(defaultTicks(page.rows)));
  // "Recommend to the client" (AIV-P1-471): nobody by default; unticking someone takes their recommendation with them.
  const [recommended, setRecommended] = useState<ReadonlySet<string>>(() => new Set());
  const [everyone, setEveryone] = useState(false);
  const [nextKey, setNextKey] = useState(1);
  const [recipients, setRecipients] = useState<SendView['recipients']>(() => [
    page.recipient ? { key: 0, ...page.recipient, owner: true } : { key: 0, name: '', email: '', owner: false },
  ]);
  const [answerBy, setAnswerBy] = useState(page.answerBy[0] ?? '');
  const [remind, setRemind] = useState(page.outbound);
  const [note, setNote] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const [pending, run] = usePending();
  const [error, setError] = useState<SendView['error']>(null);
  const [linked, setLinked] = useState<SendView['linked']>(null);
  const [emailed, setEmailed] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [emailPreview, setEmailPreview] = useState<SendView['email']>({ status: 'off' });
  const [reason, setReason] = useState('');
  const [reissueReason, setReissueReason] = useState('');
  const [reissueLocked, setReissueLocked] = useState(false);
  const [reissuing, setReissuing] = useState<string | null>(null);
  const undoUntil = page.sent?.undoUntil?.getTime() ?? 0;
  // Re-rendered when the window ends; a refused late undo closes it at once.
  const [, setWindowEnded] = useState(0);
  const [undoClosed, setUndoClosed] = useState(false);
  const undoOpen = !undoClosed && undoUntil > now();
  const [undoing, setUndoing] = useState(false);
  const [undo, setUndo] = useState<SendView['undo']>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [revokeFailed, setRevokeFailed] = useState(false);

  // "Undo send" gives way to "Revoke link" when its window ends; the server refuses a late undo anyway.
  useEffect(() => {
    const left = undoUntil - now();
    if (left <= 0) return;
    const timer = setTimeout(() => setWindowEnded((n) => n + 1), left);
    return () => clearTimeout(timer);
  }, [undoUntil, now]);

  // Read as the person types (AIV-P1-477): each field says what it lacks, and Send stays off until none does.
  const errors = recipientErrors(recipients);
  const recipientsComplete = errors.every((e) => Object.keys(e).length === 0);
  const noteTooLong = note.trim().length > NOTE_MAX;
  return {
    showSent,
    onAnother: () => {
      setShowSent(false);
      setUndo(null);
    },
    ticked,
    onTick: (id, on) => {
      setTicked((current) => toggled(current, id, on));
      if (!on) setRecommended((current) => toggled(current, id, false));
    },
    recommended,
    onRecommend: (id, on) => setRecommended((current) => toggled(current, id, on)),
    everyone,
    onEveryone: () => setEveryone((on) => !on),
    recipients,
    onRecipientChange(index, field, value) {
      setRecipients((rows) =>
        rows.map((r, i) => (i === index ? { ...r, [field]: value, owner: field === 'email' ? false : r.owner } : r)),
      );
    },
    onAdd:
      recipients.length < RECIPIENTS_MAX
        ? () => {
            setRecipients((rows) => [...rows, { key: nextKey, name: '', email: '', owner: false }]);
            setNextKey(nextKey + 1);
          }
        : null,
    onRemove(index) {
      setRecipients((rows) => rows.filter((_, i) => i !== index));
    },
    errors,
    answerBy,
    onAnswerBy: setAnswerBy,
    remind,
    onRemind: setRemind,
    note,
    onNote: setNote,
    noteTooLong,
    previewing,
    onPreview: setPreviewing,
    canSend: ticked.size > 0 && recipientsComplete && !noteTooLong && !pending,
    pending,
    error,
    confirming,
    onConfirming(open) {
      setConfirming(open);
      // The email as it will leave (AIV-P1-551), from the server's template; where none leaves, nothing to show.
      if (!open || !page.outbound) return;
      setEmailPreview({ status: 'loading' });
      void services
        .previewShortlistEmail({
          jobId: page.jobId,
          candidateIds: page.rows.filter((r) => ticked.has(r.candidateId)).map((r) => r.candidateId),
          recipientName: recipients[0]?.name.trim() ?? '',
        })
        .then(setEmailPreview, () => setEmailPreview({ status: 'off' }));
    },
    email: emailPreview,
    reason,
    onReasonChange: setReason,
    reissueReason,
    reissueLocked,
    onReissueReason: setReissueReason,
    async onSend() {
      if (ticked.size === 0 || noteTooLong || !recipientsComplete) return;
      await run(async () => {
        setError(null);
        setLinked(null);
        setCopied(null);
        const input = {
          jobId: page.jobId,
          // In rank order, as the page lists them.
          candidateIds: page.rows.filter((r) => ticked.has(r.candidateId)).map((r) => r.candidateId),
          // From the same rows, so a person who left the ranking is neither sent nor recommended.
          recommended: page.rows
            .filter((r) => ticked.has(r.candidateId) && recommended.has(r.candidateId))
            .map((r) => r.candidateId),
          recipients: recipients.map(({ name, email }) => ({ name, email })),
          answerBy,
          remind,
          note,
          reason,
        };
        const result: SendResult | FeatureLock = await services.sendShortlist(input);
        setConfirming(false);
        // The page shows the locked state; this is a plan that changed while it was open.
        if ('feature' in result) return setError('failed');
        if (result.status === 'error') return setError(result.error);
        setReason('');
        // Each link once, to copy (AIV-P1-477), emailed or not.
        setLinked(result.links.length > 0 ? result.links : null);
        setEmailed(result.status === 'sent');
        setPreviewing(false);
        setShowSent(true);
        setUndo(null);
        setUndoClosed(false);
        router.refresh();
      });
    },
    linked,
    emailed,
    copied,
    onCopy(url) {
      void (services.copy ?? ((text: string) => copyWhenReady(Promise.resolve(text))))(url).then(
        () => setCopied(url),
        () => setCopied(null),
      );
    },
    reissuing,
    // Each link's card starts with no reason of its own (AIV-P1-517).
    onReissuing: (shareId) => {
      setReissuing(shareId);
      setReissueReason('');
      setReissueLocked(false);
    },
    async onReissue(shareId, client) {
      const packId = page.sent?.packId;
      if (!packId) return;
      const url = await services.reissueClientLink({ jobId: page.jobId, packId, shareId, reason: reissueReason });
      // The card says it did not go through; the old link still works.
      if (typeof url !== 'string') {
        setReissueLocked(url !== null);
        throw new Error('reissue refused');
      }
      setReissuing(null);
      setReissueReason('');
      setLinked([{ client, url }]);
      setEmailed(false);
      setCopied(null);
      router.refresh();
    },
    undoOpen,
    undoing,
    undo,
    onUndo() {
      const packId = page.sent?.packId;
      if (!packId) return;
      setUndoing(true);
      void services
        .undoSend({ jobId: page.jobId, packId })
        .then(
          (outcome) => {
            setUndo(outcome);
            if (outcome === 'expired') setUndoClosed(true);
            if (outcome === 'undone') {
              // Back to the draft as it was: the ticks, recipients and note are still here.
              setShowSent(false);
              setLinked(null);
            }
            router.refresh();
          },
          () => setUndo('failed'),
        )
        .finally(() => setUndoing(false));
    },
    revoking,
    revokeFailed,
    onRevoke(shareId) {
      const packId = page.sent?.packId;
      if (!packId) return;
      setRevoking(shareId);
      setRevokeFailed(false);
      void services
        .revokeClientLink({ jobId: page.jobId, packId, shareId })
        .then(
          (ok) => {
            setRevokeFailed(!ok);
            if (ok) router.refresh();
          },
          () => setRevokeFailed(true),
        )
        .finally(() => setRevoking(null));
    },
  };
}

const toggled = (current: ReadonlySet<string>, id: string, on: boolean) => {
  const next = new Set(current);
  if (on) next.add(id);
  else next.delete(id);
  return next;
};
