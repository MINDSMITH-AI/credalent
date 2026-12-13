import { useEffect, useRef, useState } from 'react';
import { copyWhenReady } from '@/features/decision-pack';
import {
  FIELDS,
  KINDS,
  subjectProblem,
  type Field,
  type Kind,
  type MessageError,
  type MessagePage,
  type MessageView,
  type Recipient,
  type When,
} from '../domain/message.ts';
import * as actions from '../services/message.ts';

/** The people each kind goes to on this page; a kind with nobody is not offered. */
const peopleFor = (page: MessagePage, kind: Kind): Recipient[] =>
  (kind === 'own' ? page.selection : page.decisions?.[kind]) ?? [];

/**
 * Message candidates (AIV-P2-073, AIV-P2-074): the kind, what the person writes for each kind, "Preview as" one person
 * (the real template from the server, a moment after typing stops), the confirm card and its one send, and "Copy email"
 * per person where sending is off. Nothing is queued but by "Send" in the confirm card (AGENTS.md 1.5).
 */
const SERVICES = { ...actions, copyWhenReady };

type Preview = MessageView['preview'];

export function useMessageController(
  page: MessagePage,
  tokens: Record<Field, string>,
  services = SERVICES,
): MessageView {
  const kinds = KINDS.filter((k) => peopleFor(page, k).length > 0);
  const [kind, setKind] = useState<Kind>(kinds.includes(page.kind) ? page.kind : (kinds[0] ?? page.kind));
  const [drafts, setDrafts] = useState(page.drafts);
  const draft = drafts[kind];
  const people = peopleFor(page, kind);
  // Who the email can reach: someone with no address on record is named, and left out of the send.
  const reachable = people.filter((p) => p.reachable);
  const [previewAs, setPreviewAs] = useState<string | null>(null);
  const shown = people.find((p) => p.applicationId === previewAs) ?? people[0] ?? null;
  /** The newest preview answer, for the request it answered. */
  const [answer, setAnswer] = useState<{ key: string; preview: Preview } | null>(null);
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [when, setWhen] = useState<When>('now');
  const [error, setError] = useState<MessageError | null>(null);
  const [allOpen, setAllOpen] = useState(false);
  const [allError, setAllError] = useState<MessageError | null>(null);
  const [copied, setCopied] = useState<{ name: string | null; ok: boolean } | null>(null);
  const opening = useRef<HTMLTextAreaElement>(null);

  const input = (ids: readonly string[]) => ({
    jobId: page.jobId,
    kind,
    packId: kind === 'own' ? null : (page.decisions?.packId ?? null),
    applicationIds: ids,
    subject: draft.subject,
    text: draft.text,
  });
  const subjectError = subjectProblem(
    draft.subject,
    people.map((p) => p.name),
  );
  const written = draft.subject.trim() !== '' && draft.text.trim() !== '';

  // The real template for the person shown, once typing stops for a moment; only the answer to the newest ask is shown.
  const ask =
    shown && written && !subjectError
      ? JSON.stringify({ ...input(people.map((p) => p.applicationId)), applicationId: shown.applicationId })
      : null;
  const preview: Preview = !ask ? { status: 'empty' } : answer?.key === ask ? answer.preview : { status: 'loading' };
  useEffect(() => {
    if (!ask) return;
    const timer = setTimeout(() => {
      services.previewMessage(JSON.parse(ask)).then(
        (r) => setAnswer({ key: ask, preview: r.status === 'ready' ? r : { status: 'failed' } }),
        () => setAnswer({ key: ask, preview: { status: 'failed' } }),
      );
    }, 400);
    return () => clearTimeout(timer);
  }, [ask, services]);

  // "Send all N": each decision group's reachable people not yet emailed, with that group's own draft.
  const allGroups = (['advance', 'not_advanced'] as const).flatMap((k) => {
    const to = (page.decisions?.[k] ?? []).filter((p) => p.reachable && !p.delivery);
    return to.length ? [{ kind: k, people: to, ...drafts[k] }] : [];
  });
  const allCount = allGroups.reduce((n, g) => n + g.people.length, 0);

  const edit = (change: Partial<{ subject: string; text: string }>) => {
    setError(null);
    setDrafts({ ...drafts, [kind]: { ...draft, ...change } });
  };

  return {
    kinds,
    kind,
    onKind(next: Kind) {
      setKind(next);
      setSent(false);
      setPreviewAs(null);
      setError(null);
      setCopied(null);
    },
    people,
    subject: draft.subject,
    text: draft.text,
    drafts,
    onSubject: (subject: string) => edit({ subject }),
    onText: (text: string) => edit({ text }),
    fields: FIELDS[kind],
    opening,
    /** Writes the field's token where the cursor is in the message (or at its end) and puts the cursor after it. */
    onInsert(field: Field) {
      const box = opening.current;
      const at = box?.selectionStart ?? draft.text.length;
      const end = box?.selectionEnd ?? at;
      const token = tokens[field];
      edit({ text: draft.text.slice(0, at) + token + draft.text.slice(end) });
      requestAnimationFrame(() => {
        box?.focus();
        box?.setSelectionRange(at + token.length, at + token.length);
      });
    },
    subjectError,
    shown,
    onPreviewAs: setPreviewAs,
    preview,
    // Someone still without this email: a page reopened after its send offers no second "Sent." with nothing sent.
    canReview: written && !subjectError && reachable.some((p) => !p.delivery) && !sent,
    open,
    onOpenChange(next: boolean) {
      setOpen(next);
      setError(null);
    },
    error,
    sent,
    when,
    onWhen: setWhen,
    /** "Send": rejects with the server's refusal so the card shows it; on success the card closes on the sent state. */
    async onSend() {
      const result = await services.sendMessage({
        ...input(reachable.map((p) => p.applicationId)),
        sendId: page.sendId,
        when,
      });
      if (result.status === 'error') {
        setError(result.error);
        throw new Error(result.error);
      }
      setSent(true);
      setOpen(false);
    },
    all: {
      groups: allGroups,
      count: allCount,
      // Not again once something was sent from this page: the people just emailed would only be skipped.
      canSend:
        page.outbound &&
        !sent &&
        !!page.decisions &&
        allCount > 0 &&
        allGroups.every(
          (g) =>
            g.subject.trim() !== '' &&
            g.text.trim() !== '' &&
            !subjectProblem(
              g.subject,
              g.people.map((p) => p.name),
            ),
        ),
      open: allOpen,
      error: allError,
      onOpenChange(next: boolean) {
        setAllOpen(next);
        setAllError(null);
      },
      /** The card's Confirm: marks the request as coming from the confirm card (`confirmed`); the server re-checks everything. */
      async onSend() {
        if (!page.decisions) return;
        const result = await services.sendAllMessages({
          confirmed: true,
          jobId: page.jobId,
          packId: page.decisions.packId,
          sendId: page.sendId,
          when,
          messages: allGroups.map((g) => ({
            kind: g.kind,
            applicationIds: g.people.map((p) => p.applicationId),
            subject: g.subject,
            text: g.text,
          })),
        });
        if (result.status === 'error') {
          setAllError(result.error);
          throw new Error(result.error);
        }
        setSent(true);
        setAllOpen(false);
      },
    },
    copied,
    /** "Copy email" for one person, where sending is off: their subject, a blank line, then the email's text. */
    async onCopy(person: Recipient) {
      setCopied(null);
      setError(null);
      const copying = services.copyMessage({
        ...input(people.map((p) => p.applicationId)),
        applicationId: person.applicationId,
      });
      const text = copying.then((r) =>
        r.status === 'ready' ? `${r.subject}\n\n${r.text}` : Promise.reject(new Error(r.error)),
      );
      const ok = await services.copyWhenReady(text).then(
        () => true,
        () => false,
      );
      const result = await copying.catch(() => null);
      if (result?.status === 'error') setError(result.error);
      setCopied({ name: person.name, ok: ok && result?.status === 'ready' });
    },
  };
}
