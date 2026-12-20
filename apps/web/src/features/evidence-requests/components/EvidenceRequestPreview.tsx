'use client';

import { useFormatter, useTranslations } from '@credalent/i18n/react';
import {
  Button,
  buttonClassName,
  Checkbox,
  Dialog,
  DialogFooter,
  Input,
  Kpi,
  Label,
  Note,
  PreviewConfirmCard,
  StatusBadge,
  SuccessBanner,
  Textarea,
} from '@credalent/ui';
import Link from 'next/link';
import { useId, useRef } from 'react';
import {
  firstNameOf,
  MESSAGE_MAX,
  previewPath,
  REASON_MAX,
  sendsTemplateUnedited,
  type PreviewPerson,
  type RequestPreviewView,
} from '../domain/request.ts';
import { ItemWording, QuestionEditor, WordingStatus } from './RequestForm.tsx';

// AIV-P1-512 (Credalent Blue, docs/01-design/artboards/R-EvidenceRequest.dc.html): the preview is the shared
// PreviewConfirmCard dialog on the five pages that open it (every table and row action opens a dialog, owner,
// 18 Dec 2026), so the artboard's page is not drawn as one. Not
// ported, with reasons: the page head and "Ask Credalent" strip (the host page has its own head and assistant); the
// "What the candidate gets" and "Open requests" cards (no request counts are loaded here; AGENTS.md 1.7 forbids
// inventing them); the per-person avatar row with an expandable quoted ask
// (each person's whole message is shown and editable instead, so a recruiter reads what is sent); the highlight on the
// ask (it marks cited evidence only, AGENTS.md 4); the note's reminder line and "Two minutes" are one person's only (the
// bulk preview's consequence line says the reminders); it reads "A reminder", not the artboard's "One reminder", as the count is the
// workspace's setting. Ported: "Not sent yet" chip, the artboard's "Two minutes for the
// candidate. Declining costs nothing." and "Nothing is sent until you confirm. A reminder after 2 days, at most twice."
// line (Note), and the link panel as a Card. The two Kpis are drawn as "Open claims now" (observed: the claims and
// asks these requests name) and "if all answer" (projection, always "Not yet available": no score or projection is
// loaded here, and a reply counts zero until it is inspected and backs the claim, AGENTS.md 1.6); the artboard draws
// 7 to 4 open claims. The bulk note reads "Nothing is sent until you confirm." alone.
// AIV-P1-038: the evidence request preview, in the shared PreviewConfirmCard dialog where the Candidate artboard
// (docs/01-design/artboards/Candidate.dc.html) draws it inline under the profile's header; with several people it is the
// Candidates and Evidence artboards' bulk preview. Deviations:
// - "Reason, recorded in the audit log" (AIV-P1-517), the request's audit note, which no artboard draws; Send waits for it;
// - where sending is off (OUTBOUND, AIV-P1-165), or for one candidate with no email on file (AIV-P1-286), the confirm
//   reads "Create request and copy link" and the follow-up
//   checkbox is left out: Credalent sends nothing, so it chases nothing (AIV-P1-204); the link panel and "Make a new
//   link" are not on the artboard, which draws only the emailed request; the confirm is disabled while a message is
//   still the unedited template, which quotes claims as recorded;
// - the sent banner says "Their assessment updates when they reply", not "Her": Credalent does not know a pronoun;
// - the reminder line and the follow-up checkbox state the workspace's settings (AIV-P1-107), not a fixed "2 days, at
//   most twice"; with follow-up unticked the bulk line reads "No automatic reminders.";
// - the bulk preview and its sent banner use the Evidence artboard's copy ("evidence requests to 3 people", "each get a
//   message naming only their own gaps… Reminders after…", "My desk will tell you if anyone goes quiet") on the
//   ranking too, which draws "evidence request to 3 people" and "Credalent follows up after 2 days and flags…": one
//   shared preview, one copy;
// - the names are joined as the locale lists them ("Priya Nair, Omar Al Suwaidi, and Maria Santos"), with the serial
//   comma the artboard leaves out;
// - shortcut: "My desk will tell you if anyone goes quiet" is the artboard's promise, but My desk does not list quiet
//   requests until AIV-P2-017 consumes EvidenceRequestQuiet.v1; meanwhile the Evidence page's request line reads
//   "no reply". Keep the copy only if the owner accepts it before AIV-P2-017 ships;
// - the bulk preview leaves out "See what they will see": it shows each person's own message inline, and the upload
//   page preview is one request's;
// - "Sends by email from your address" reads "Sends by email, with replies to you": Credalent sends it, as the email
//   layout says ("Replies go to {name}");
// - the bulk preview shows each person's own message, so a recruiter reads what each will get before sending;
// - the template's label is "Message" with a note, never "drafted by Credalent", when the model did not draft it; a
//   person's saved edit is "Message" too;
// - the "Not sent yet" chip sits under the title, not on its row: inside the heading it would join the preview's name;
// - AIV-P1-500: a CV link Credalent could not open is a ticked item with the address the CV gave, which the artboard
//   does not draw; it cannot be unticked (cancel the preview to leave it out), and the message names it without the address;
// - one person's preview lists what the request asks for (AIV-P1-210), which the artboard does not draw: its claims as
//   recorded and, last, "A public repository of your own work" for a listed GitHub profile Credalent could not read,
//   with a checkbox to leave it out unless it is the only item; the bulk preview sends every item. Left out, it is
//   removed at the send, so "See what Maria will see" still shows its slot until then;
// - and, last, "Prove your GitHub account" (AIV-P1-187) when the authorship cap holds a CV-profile
//   repository down: it cannot be left out, and the message gains one line asking for it.
// - AIV-P1-455, AIV-P1-466: a competency ask lists as "Nothing is on file for {competency} yet: {evidence expected}",
//   after the claims; the message asks for it in the rubric's words, unquoted, so a draft of asks alone needs no rewrite.
// - AIV-P2-163: one person's preview is a form the artboard does not draw: each claim or ask has "Edit wording" (the
//   upload page shows the person's wording in its place), and "Your questions" adds the recruiter's own questions and a
//   work sample (RequestForm.tsx lists those deviations). Every change is saved on the draft; nothing is sent until the
//   confirm.

export function EvidenceRequestPreview({ view }: { view: RequestPreviewView }) {
  const t = useTranslations('evidenceRequests');
  const { status, people } = view;
  const one = people.length === 1 ? people[0] : undefined;
  return (
    <>
      {/* Mounted empty from the start: a status region that mounts with its text in it is often not announced. */}
      <SuccessBanner>
        {status === 'sent' &&
          (one ? t('sentOne', { name: one.name ?? t('unnamed') }) : t('sentMany', { count: people.length }))}
      </SuccessBanner>
      {/* Drafting is announced, never drawn above the table (AIV-P1-681); mounted empty, so the text is announced. Not a
          dialog: one closing as the card opens would leave the card nothing to return focus to. */}
      <p aria-live="polite" className="sr-only">
        {status === 'drafting' && t('drafting')}
      </p>
      {status === 'ready' ? (
        <Card view={view} />
      ) : status === 'linked' ? (
        <LinkPanel view={view} />
      ) : status === 'linkSent' ? (
        // shortcut: a link request's status shows only when "Request evidence" is opened again: the profile has no
        // request-status line for any request yet; add one with the profile's request history (AIV-P1-021).
        <Dialog
          open
          onOpenChange={(open) => !open && view.onCancel()}
          title={t('link.title', { name: one?.name ?? t('unnamed') })}
          closeLabel={t('link.close')}
        >
          <div className="flex flex-col items-start gap-2">
            <StatusBadge status="informational" label={t('link.status')} />
            <p className="text-body text-text-2">{t('link.followUpYourself')}</p>
          </div>
          <DialogFooter>
            <Button onClick={view.onReissuePreview}>{t('link.newLink')}</Button>
            <Button variant="ghost" onClick={view.onCancel}>
              {t('link.close')}
            </Button>
          </DialogFooter>
        </Dialog>
      ) : status === 'reissue' ? (
        <PreviewConfirmCard
          open
          onOpenChange={() => {}}
          closeLabel={t('link.close')}
          title={t('link.reissueTitle', { name: one?.name ?? t('unnamed') })}
          consequence={t('link.reissueConsequence')}
          confirmLabel={t('link.newLink')}
          pendingLabel={t('link.reissuing')}
          cancelLabel={t('cancel')}
          errorMessage={t('link.reissueFailed')}
          onConfirm={view.onReissue}
          onCancel={view.onCancel}
        />
      ) : (
        status !== 'idle' &&
        status !== 'sent' &&
        status !== 'drafting' && (
          // In a dialog too, so nothing is drawn above the table (AIV-P1-681).
          <Dialog open onOpenChange={(open) => !open && view.onCancel()} title={t('open')} closeLabel={t('link.close')}>
            <p className="text-body text-text">{t(status === 'failed' ? 'openFailed' : status)}</p>
            <DialogFooter>
              <Button onClick={view.onCancel}>{t('link.close')}</Button>
            </DialogFooter>
          </Dialog>
        )
      )}
    </>
  );
}

function Card({ view }: { view: RequestPreviewView }) {
  const t = useTranslations('evidenceRequests');
  const reasonId = useId();
  const format = useFormatter();
  const { people } = view;
  const one = people.length === 1 ? people[0] : undefined;
  const nameOf = (person: PreviewPerson) => person.name ?? t('unnamed');
  const unedited = people.some((person) => sendsTemplateUnedited(person.message, person.templateAsk));
  const reminders = { days: view.policy.afterDays, max: view.policy.maxCount };
  return (
    <PreviewConfirmCard
      key={view.opened}
      open
      onOpenChange={() => {}}
      closeLabel={t('link.close')}
      title={one ? t('titleOne', { name: nameOf(one) }) : t('titleMany', { count: people.length })}
      consequence={
        one
          ? t(view.canSend ? 'consequenceOne' : 'consequenceLink', {
              count: one.competencies,
              asks: one.asks.length,
              links: one.links.length,
              profileOnly: one.competencies === 0 && one.asks.length === 0 && one.links.length === 0 ? 'yes' : 'no',
            })
          : !view.canSend
            ? t('consequenceOff')
            : t('consequenceMany', {
                names: format.list(people.map(nameOf), { type: 'conjunction' }),
                ...reminders,
                followUp: view.followUp && view.policy.maxCount > 0 ? 'on' : 'off',
              })
      }
      // Off, only one request is created by link; the bulk preview keeps "Send N requests", disabled (AIV-P1-107).
      confirmLabel={view.canSend || !one ? t('send', { count: people.length }) : t('sendLink')}
      pendingLabel={t(view.canSend || !one ? 'sending' : 'sendingLink')}
      confirmDisabled={(!view.canSend && !one) || unedited || !view.reason.trim()}
      secondaryAction={
        one && (
          <Link href={previewPath(view.jobId, one.requestId)} className={buttonClassName()}>
            {t('seeWhat', { named: firstNameOf(one.name) ? 'yes' : 'no', firstName: firstNameOf(one.name) ?? '' })}
          </Link>
        )
      }
      cancelLabel={t('cancel')}
      errorMessage={t(
        view.sendError === null || view.sendError === 'failed' ? 'failed' : `sendRefused.${view.sendError}`,
        { named: view.refusedName ? 'yes' : 'no', name: view.refusedName ?? '' },
      )}
      onConfirm={view.onSend}
      onCancel={view.onCancel}
    >
      <StatusBadge status="informational" label={t('notSent')} />
      <OpenClaims people={people} />
      <ul className="mt-3 flex flex-col gap-4">
        {people.map((person) => (
          <Message
            key={person.requestId}
            person={person}
            label={
              one ? t(person.source === 'model' ? 'drafted' : 'template') : t('messageTo', { name: nameOf(person) })
            }
            view={view}
          />
        ))}
      </ul>
      {one && <Items person={one} view={view} />}
      {one && view.form && <QuestionEditor editor={view.form.editor} />}
      <Note className="mt-3">
        {one ? (
          <>
            {view.canSend
              ? t('nothingSent', { followUp: view.followUp && view.policy.maxCount > 0 ? 'on' : 'off', ...reminders })
              : t('nothingSentLink')}{' '}
            {t('twoMinutes')}
          </>
        ) : (
          t('nothingSentMany')
        )}
      </Note>
      {view.skipped.length > 0 && (
        <p className="mt-3 text-meta text-text-2">
          {t('skipped', {
            people: format.list(
              view.skipped.map(({ name, outcome }) => t('skippedPerson', { name: name ?? t('unnamed'), outcome })),
              { type: 'conjunction' },
            ),
          })}
        </p>
      )}
      {/* A workspace that never follows up has nothing to turn off. */}
      {view.canSend && view.policy.maxCount > 0 && (
        <Checkbox
          className="mt-3"
          label={t('followUp', reminders)}
          checked={view.followUp}
          onChange={(event) => view.onFollowUpChange(event.target.checked)}
        />
      )}
      {/* AIV-P1-517: the person's reason is the audit note of each request; Send waits for it. */}
      <div className="mt-3 flex flex-col gap-1.5">
        <Label htmlFor={reasonId}>{t('reason')}</Label>
        <Textarea
          id={reasonId}
          required
          rows={2}
          maxLength={REASON_MAX}
          value={view.reason}
          onChange={(event) => view.onReasonChange(event.target.value)}
        />
      </div>
      {/* Mounted empty with the card: a status region that mounts with its text in it is often not announced. */}
      <output className="mt-2 block text-meta text-text-2">
        {view.saved !== null && t(view.saved ? 'saved' : 'saveFailed')}
      </output>
    </PreviewConfirmCard>
  );
}

/** The artboard's "Now / If all three answer" Kpis. The projection has no figure: see the header comment. */
function OpenClaims({ people }: { people: PreviewPerson[] }) {
  const t = useTranslations('evidenceRequests.kpi');
  const open = people.reduce((sum, p) => sum + p.claims.length, 0);
  return (
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <Kpi
        label={t('now')}
        value={String(open)}
        unit={t('unit', { count: open })}
        basis="observed"
        basisLabel={t('observed')}
        notAvailableLabel={t('notAvailable')}
      />
      <Kpi
        label={t('ifAnswered', { count: people.length })}
        value={null}
        basis="projection"
        basisLabel={t('projection')}
        notAvailableLabel={t('notAvailable')}
        detail={t('ifDetail')}
      />
    </div>
  );
}

function Message({ person, label, view }: { person: PreviewPerson; label: string; view: RequestPreviewView }) {
  const t = useTranslations('evidenceRequests');
  const id = useId();
  const noteId = useId();
  // The note stays while the template's quoted claims stand, a saved greeting-only edit included.
  const noted = person.source === 'template' || sendsTemplateUnedited(person.message, person.templateAsk);
  return (
    <li className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {noted && (
        <span id={noteId} className="text-meta text-text-2">
          {t('templateNote')}
        </span>
      )}
      <Textarea
        id={id}
        rows={6}
        maxLength={MESSAGE_MAX}
        className="resize-y"
        aria-describedby={noted ? noteId : undefined}
        value={person.message}
        onChange={(event) => view.onMessageChange(person.requestId, event.target.value)}
        onBlur={() => view.onMessageBlur(person.requestId)}
      />
    </li>
  );
}

/**
 * What one request asks for: its claims as recorded, then the competencies with nothing on file and their rubric line
 * (AIV-P1-455, AIV-P1-466), then the listed-profile item (AIV-P1-210).
 */
function Items({ person, view }: { person: PreviewPerson; view: RequestPreviewView }) {
  const t = useTranslations('evidenceRequests');
  const id = useId();
  const { claims, asks, links, listedProfile, confirmLogin } = person;
  const { form } = view;
  return (
    <section aria-labelledby={id} className="mt-3 flex flex-col gap-1.5">
      <h3 id={id} className="text-meta font-bold text-text">
        {t('items.title')}
      </h3>
      <ol className="flex list-decimal flex-col gap-1 ps-5 text-body">
        {/* AIV-P2-163: each claim and ask as the upload page words it, with "Edit wording". */}
        {form
          ? form.items.map((item, i) => (
              <li key={item.key}>
                <ItemWording n={i + 1} item={item} wording={form.wording} />
              </li>
            ))
          : [
              ...claims.map((text, i) => <li key={i}>{t('message.quoted', { text })}</li>),
              ...asks.map((ask, i) => (
                <li key={`ask-${i}`}>
                  {t('items.nothingOnFile', {
                    competency: ask.name ?? t('items.thisCompetency'),
                    expected: ask.expected,
                  })}
                </li>
              )),
            ]}
        {links.map((url, i) => (
          <li key={`link-${i}`}>
            {/* A CV link is the recruiter's to see here, never in the message (AIV-P1-500); the item is always sent. */}
            <Checkbox label={t('items.link')} checked disabled />
            <span className="block ps-7 font-mono text-meta break-all text-text-2">{url}</span>
          </li>
        ))}
        {listedProfile !== null && (
          <li>
            {/* The only item cannot be left out: there would be nothing to send. */}
            {claims.length === 0 && asks.length === 0 && links.length === 0 ? (
              t('items.listedProfile')
            ) : (
              <Checkbox
                label={t('items.listedProfile')}
                checked={listedProfile}
                onChange={(event) => view.onListedProfileChange(person.requestId, event.target.checked)}
              />
            )}
          </li>
        )}
        {confirmLogin && <li>{t('items.confirmLogin')}</li>}
      </ol>
      {listedProfile !== null && claims.length + asks.length + links.length > 0 && (
        <p className="text-meta text-text-2">{t('items.leaveOut')}</p>
      )}
      {form && <WordingStatus wording={form.wording} />}
    </section>
  );
}

/** The link and the message to copy, shown once (AIV-P1-204): the person sends them; Credalent emailed nothing. */
function LinkPanel({ view }: { view: RequestPreviewView }) {
  const t = useTranslations('evidenceRequests');
  const linkId = useId();
  const messageId = useId();
  const input = useRef<HTMLInputElement>(null);
  // shortcut: opened by the Confirm its own mount replaces, so on close focus falls to the page, not to "Request
  // evidence"; pass the page's opener as onCloseAutoFocus if keyboard users report it.
  const name = view.people[0]?.name ?? t('unnamed');
  if (!view.link) return null;
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && view.onCancel()}
      title={t('link.title', { name })}
      closeLabel={t('link.close')}
      // The link is shown once: focus lands on it, ready to copy.
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        input.current?.focus();
      }}
    >
      <div className="flex flex-col gap-3">
        <StatusBadge status="informational" label={t('link.status')} />
        {view.link.reason && <p className="text-body font-bold">{t(`link.why.${view.link.reason}`)}</p>}
        <p className="text-body">{t('link.once', { name })}</p>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={linkId}>{t('link.linkLabel')}</Label>
          <div className="flex gap-2">
            <Input ref={input} id={linkId} readOnly value={view.link.url} className="flex-1" />
            <Button aria-label={t('link.copyLink')} onClick={() => view.onCopy('link')}>
              {t('link.copy')}
            </Button>
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={messageId}>{t('link.messageLabel')}</Label>
          <Textarea id={messageId} readOnly rows={6} value={view.link.message} />
          <Button className="self-start" aria-label={t('link.copyMessage')} onClick={() => view.onCopy('message')}>
            {t('link.copy')}
          </Button>
        </div>
        <p className="text-meta text-text-2">{t('link.followUpYourself')}</p>
        {/* Mounted empty with the panel: a status region that mounts with its text in it is often not announced. */}
        <output className="block text-meta text-text-2">{view.copied && t(`link.copied.${view.copied}`)}</output>
      </div>
      <DialogFooter>
        <Button onClick={view.onCancel}>{t('link.close')}</Button>
      </DialogFooter>
    </Dialog>
  );
}
