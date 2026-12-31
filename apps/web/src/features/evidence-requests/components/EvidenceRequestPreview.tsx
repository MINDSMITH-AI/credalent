'use client';

import { useFormatter, useTranslations } from '@credalent/i18n/react';
import {
  Button,
  buttonClassName,
  Checkbox,
  Dialog,
  DialogFooter,
  Kpi,
  Label,
  Note,
  PreviewConfirmCard,
  StatusBadge,
  SuccessBanner,
  Textarea,
} from '@credalent/ui';
import { ExternalLink } from 'lucide-react';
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
import { FactsBlock } from './FactsBlock.tsx';
import { ItemWording, QuestionEditor, WordingStatus } from './RequestForm.tsx';
import { RequestStatusChip } from './RequestStatusChip.tsx';
import { NewLinkPanel, SendAnyWay, SendAnyWayNotes, ShareLinkStep } from './SendAnyWay.tsx';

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
// - AIV-P2-163: one person's preview also offers "Copy link" and "Share on WhatsApp" (SendAnyWay.tsx lists those
//   deviations); where sending is off (OUTBOUND, AIV-P1-165), or for one candidate with no email on file (AIV-P1-286),
//   the confirm itself reads "Copy link" and the follow-up checkbox is left out (Credalent cannot email the reminders);
//   "Make a new link" is not on the artboard, which draws only the emailed request; a send that did not go through
//   reads "Not sent" with "Try again"; the confirm is disabled while a message is still the unedited template, which
//   quotes claims as recorded;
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
// - one person's secondary actions read "Preview", "Copy link" and "WhatsApp", each with an icon, so the five actions
//   fit one row at the shared dialog width (owner, 22 Dec 2026); their accessible names say the whole action, and the
//   preview opens in a new tab so the dialog is not lost;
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
// - AIV-P2-163: the "Practical facts" block (FactsBlock.tsx) follows the questions, and a person refused a draft about
//   the work (nothing on file, or held) is offered "Ask your own questions"; neither is drawn.
// - AIV-P2-163: one person's preview is a form the artboard does not draw: each claim or ask has "Edit wording" (the
//   upload page shows the person's wording in its place), and "Your questions" adds the recruiter's own questions and a
//   work sample (RequestForm.tsx lists those deviations). Every change is saved on the draft; nothing is sent until the
//   confirm.
// - AIV-P1-783: a message Credalent could not draft offers "Try again" beside writing it by hand, and the opening line
//   says the candidate also sees the upload page, not the artboard's "The candidate sees only this message".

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
        <NewLinkPanel view={view} />
      ) : status === 'shareLink' ? (
        <ShareLinkStep view={view} />
      ) : status === 'linkSent' ? (
        <Dialog
          open
          onOpenChange={(open) => !open && view.onCancel()}
          title={t('link.title', { name: one?.name ?? t('unnamed') })}
          closeLabel={t('link.close')}
        >
          <RequestStatusChip state={view.requestState ?? 'sentByLink'} />
          <DialogFooter
            cancel={
              <Button variant="ghost" onClick={view.onCancel}>
                {t('link.close')}
              </Button>
            }
            main={<Button onClick={view.onReissuePreview}>{t('link.newLink')}</Button>}
          />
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
            <p className="text-body text-text">
              {status === 'notAssessed'
                ? t('notAssessed', { named: view.askOwn?.name ? 'yes' : 'no', name: view.askOwn?.name ?? '' })
                : t(status === 'failed' ? 'openFailed' : status)}
            </p>
            {/* AIV-P2-163: what scores nothing may still be asked, of someone held too. */}
            {view.askOwn && <p className="text-body text-text-2">{t('askOwnHint')}</p>}
            <DialogFooter
              cancel={<Button onClick={view.onCancel}>{t('link.close')}</Button>}
              main={
                view.askOwn && (
                  <Button variant="primary" onClick={view.askOwn.onOpen}>
                    {t('askOwn')}
                  </Button>
                )
              }
            />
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
  // Credalent emails it; else one person's confirm is "Copy link" (AIV-P2-163) and a bulk preview stays disabled.
  const emails = view.canSend || !one;
  // A practical fact still being saved goes on the draft first, or the send would leave it out (AIV-P1-783).
  const blocked = unedited || !view.reason.trim() || view.form?.facts.status === 'saving';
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
              profileOnly:
                one.listedProfile !== null && one.competencies === 0 && one.asks.length === 0 && one.links.length === 0
                  ? 'yes'
                  : 'no',
              questionsOnly:
                one.competencies + one.asks.length + one.links.length === 0 &&
                one.listedProfile === null &&
                !one.confirmLogin
                  ? 'yes'
                  : 'no',
            })
          : !view.canSend
            ? t('consequenceOff')
            : t('consequenceMany', {
                names: format.list(people.map(nameOf), { type: 'conjunction' }),
                ...reminders,
                followUp: view.followUp && view.policy.maxCount > 0 ? 'on' : 'off',
              })
      }
      // Off, the bulk preview keeps "Send N requests", disabled (AIV-P1-107). After a send that did not go through
      // nothing was saved or queued, so the request reads "Not sent" and the confirm tries again (AIV-P2-163).
      confirmLabel={
        !emails
          ? t('share.copyLink')
          : view.sendError === 'failed'
            ? t('status.action.tryAgain')
            : t('send', { count: people.length })
      }
      pendingLabel={emails ? t('sending') : t('share.making')}
      confirmDisabled={(!view.canSend && !one) || blocked}
      secondaryAction={
        one && (
          <>
            {/* A new tab: the dialog and its unsent draft stay as they were (AIV-P1-722). */}
            <Link
              href={previewPath(view.jobId, one.requestId)}
              target="_blank"
              rel="noopener"
              className={buttonClassName()}
              aria-label={t('seeWhat', {
                named: firstNameOf(one.name) ? 'yes' : 'no',
                firstName: firstNameOf(one.name) ?? '',
              })}
            >
              <ExternalLink aria-hidden="true" className="size-4" />
              {t('share.preview')}
            </Link>
            <SendAnyWay view={view} disabled={blocked} />
          </>
        )
      }
      cancelLabel={t('cancel')}
      errorMessage={
        view.sendError === null || view.sendError === 'failed' ? (
          <>
            <RequestStatusChip state="notSent" /> {t('notSentDetail')}
          </>
        ) : (
          t(`sendRefused.${view.sendError}`, { named: view.refusedName ? 'yes' : 'no', name: view.refusedName ?? '' })
        )
      }
      // A link not made is said below the note (`shareError`), as for the buttons beside it; the card is ready again.
      onConfirm={emails ? view.onSend : () => view.onShareLink('copy').catch(() => false)}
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
      {one && view.form && <FactsBlock facts={view.form.facts} />}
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
      {one && <SendAnyWayNotes view={view} />}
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
      <div className="mt-3 flex flex-col gap-2">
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
  const field = useRef<HTMLTextAreaElement>(null);
  const unedited = sendsTemplateUnedited(person.message, person.templateAsk);
  const again = view.redraft?.requestId === person.requestId ? view.redraft : null;
  // The note stays while the template's quoted claims stand, a saved greeting-only edit included; a message with no
  // claim to quote (questions and facts only, AIV-P2-165) has nothing to rewrite and gets none.
  const noted = person.templateAsk !== null && (person.source === 'template' || unedited);
  return (
    <li className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      {noted && (
        <span id={noteId} className="text-meta text-text-2">
          {t('templateNote')}
        </span>
      )}
      {unedited && (
        <Button
          className="self-start"
          aria-label={t('tryAgainFor', { name: person.name ?? t('unnamed') })}
          aria-busy={(again && !again.failed) || undefined}
          // The button goes once the message is drafted: focus moves on to it.
          onClick={() => void view.onTryAgain(person.requestId).then((done) => done && field.current?.focus())}
        >
          {t(again && !again.failed ? 'draftingAgain' : 'status.action.tryAgain')}
        </Button>
      )}
      {/* Mounted empty: a status region that mounts with its text in it is often not announced. */}
      <output className="block text-meta text-err-text empty:hidden">
        {unedited && again?.failed && t('stillNotDrafted')}
      </output>
      <Textarea
        ref={field}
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
    <section aria-labelledby={id} className="mt-3 flex flex-col gap-2">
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
      {/* A draft of only questions and practical facts (AIV-P2-163). */}
      {claims.length + asks.length + links.length === 0 && listedProfile === null && !confirmLogin && (
        <p className="text-meta text-text-2">{t('items.none')}</p>
      )}
      {listedProfile !== null && claims.length + asks.length + links.length > 0 && (
        <p className="text-meta text-text-2">{t('items.leaveOut')}</p>
      )}
      {form && <WordingStatus wording={form.wording} />}
    </section>
  );
}
