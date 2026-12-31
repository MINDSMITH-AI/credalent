'use client';

import { useFormatter, useTranslations } from '@credalent/i18n/react';
import {
  ButtonRow,
  BrandScope,
  BrandStrip,
  BrandTile,
  Button,
  Card,
  Checkbox,
  FieldError,
  FilePicker,
  Input,
  Label,
  Logo,
  Note,
  PageContainer,
  ProvenanceTag,
  SuccessBanner,
  Textarea,
  Tile,
  onePress,
} from '@credalent/ui';
import { FileText, Lock, ShieldCheck, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useId, type ReactNode } from 'react';
import { ACCENT_TEXT, type BrandingView } from '@/features/branding/domain/branding.ts';
import { firstNameOf } from '@/features/evidence-requests/domain/request.ts';
import { NO_DETAILS } from '@/features/candidate-apply/domain/practicalDetails.ts';
import { LeaveDialog } from '@/features/forms';
import { initials } from '@/features/shell/domain/shell.ts';
import { FILE_TYPES, type PortalView as Page } from '@credalent/evidence';
import {
  NOTE_MAX,
  missingOf,
  portalTitle,
  portalTitleInApp,
  type ItemState,
  type PortalModel,
  type SentModel,
} from '../domain/portal.ts';
import { PortalFacts } from './PortalFacts.tsx';
import { QuestionCard } from './PortalQuestions.tsx';

// AIV-P1-041, AIV-P1-512: the candidate upload page, ported from the Credalent Blue artboard
// (docs/01-design/artboards/R-Portal.dc.html). The workspace's accent sets the primary button and links through
// `data-accent` (ADR-016, styles.css), and the header is its 4 px strip, tile and name. Deviations:
// - the heading ("Show us the work behind two things you told us") and the primary "Send to the hiring team" keep the
//   app's copy, not the artboard's "One thing would strengthen your application, {name}" and "Share my work": the page
//   holds one to many items, a claim or a competency ask, so the heading counts them and says which, and the button says
//   where the answer goes; six e2e specs select on both. Port them in one pass with those specs if the owner wants the
//   artboard's words;
// - the accent reaches the primary button and links only (ADR-016 point 1): Checkbox, RadioGroup and Tooltip keep the
//   brand action colour, and the accent button has no hover change (shortcut in styles.css);
// - the third trust line reads "You can ask for it to be deleted", not "Delete it any time": a candidate asks, a person
//   deletes (the confidentiality note and the sent page say the same);
// - "Powered by Credalent" is text (a link outside the preview), not the artboard's 20 px logo beside it;
// - "I cannot share this" is each item's checkbox, not one page-level ghost button: declining is per item, and the page
//   keeps "Save and finish later" as its ghost button;
// - the note reads "as it is. The interviewer" (copy rule: no semicolons);
// - the drop zone's limits read the app's real limit (files.limits.evidence), not the artboard's "PDF, ZIP or images, up
//   to 25 MB";
// - the item's icon tile is one generic document icon: the request stores no competency icon;
// - the trust line "Stored in the UAE" and the other two are the artboard's; "Only the hiring team sees it" is the
//   page's existing promise (AGENTS.md 1.9);
// - each item's heading is its rubric competency's name and its guidance one line for every item: the request stores
//   the claim and its competency, not the artboard's per-item title ("Your Gulf Arabic evaluation set") or advice;
// - the claim is shown as it was recorded on the request, so it can read as recruiter wording ("States they built…");
// - the checkbox is the shared Checkbox (16 px, centred), not the artboard's 18 px box aligned to the first line;
// - the upload's progress, status and errors, and the save and error lines, are not drawn: they follow FilePicker and
//   DESIGN.md (status colour with an icon and a word);
// - the lead drops "This takes about two minutes" and says "for Senior AI Engineer", not "for the … role", and the
//   confidentiality note says "this job": the product's voice rules (packages/i18n/test/copy.test.ts) forbid both;
// - the header is the workspace's (AIV-P2-079, ADR-016), which the artboard does not draw: the Settings preview's
//   "what a candidate sees" header (its 40 px tile, the name, "powered by Credalent" in small type), with the request's
//   job line kept above "powered by". "powered by Credalent" is the page's one link, so it carries the accent and
//   replaces the Credalent logo's link home. A dead link, and the pages that pass no branding, keep Credalent's header;
// - the AI disclosure with its privacy link (AIV-P1-241, ADR-021 point 6) is added under the two notes;
// - the recruiter's preview (AIV-P1-038) adds a preview note, disables the fields and has no Send or Save;
// - a link already answered opens `PortalSent` (AIV-P1-042), which the artboard does not draw: the confidentiality
//   note's "you can ask for it to be deleted" needs a place to ask, so it offers only "Delete what I sent";
// - AIV-P1-455, AIV-P1-466: a competency ask, which the artboard does not draw, reads "What would show it:" and the
//   job's "Evidence expected" line in plain text, never highlighted as "in your words": it is not her claim. A page of
//   asks only is headed "show us work for N things the job needs";
// - AIV-P1-500: a CV link Credalent could not open is its own item, which the artboard does not draw, in the artboard's
//   item layout: its title, the link she gave as "The link you gave:" (plain, not quoted as her claim), a note in place of
//   the guidance, and the same link, note, file and interview choices as any item;
// - a GitHub profile the CV lists that Credalent could not read is its own item (AIV-P1-210), in the artboard's item
//   layout: its title, the profile as "What you told us:", a note in place of the guidance, the link field and the
//   interview choice. It has no file upload: the ticket asks for a repository link;
// - the extra GitHub item (AIV-P2-111) uses sign-in to prove account control, or shows the returned login;
// - "A short note on how you did it (optional)" (AIV-P1-286), which the artboard does not draw (its guidance promises
//   one), sits between the link field and the upload, with its limit and that it is read as her own account; the
//   listed-profile item has none: it asks for a repository;
// - a signed-in candidate on an emailed link is asked, above the buttons, whether to link the answer to their account
//   (AIV-P3-013), which the artboard does not draw; opened from My applications, the page sits inside the candidate site,
//   whose header replaces this one.
// - AIV-P2-163: the "Practical facts" block follows the questions (PortalFacts.tsx lists its deviations); a page of
//   only questions and facts has its own heading and lead, since nothing on it is weighed as evidence;
// - AIV-P2-163: the recruiter's own questions and a work sample follow the items, each in the item card's layout
//   (PortalQuestions.tsx lists its deviations); an item the recruiter reworded reads as the job's words ("What would show
//   it:"), never quoted as hers.
// - AIV-P1-777: "Leave without saving?" (the shared LeaveDialog and the browser's own prompt) while something is not saved,
//   and the form turns off the browser's restoring of field values, which the artboard does not draw;
// - AIV-P2-165: a send with something missing moves focus to the first missing field, and each is marked invalid with its
//   own error line (WCAG 2.2 3.3.1, DESIGN.md forms); the line under the button stays as the summary.
// - AIV-P1-783: "I have nothing to add for the other 7" above the buttons ticks each open item's own "I cannot share
//   this", and the recruiter's message as sent is shown under the lead, since a copied link carries none.

/** The artboard's 760 px reading column, inside the header's gutters and `PageContainer`'s (AIV-P1-530). */
const column = 'mx-auto w-full max-w-190';

/**
 * The page's frame: the header with the logo and, once a link opened, the request's job. In the recruiter's preview it
 * sits inside the app's own page: no second `main`, no full-screen height. With `branding` (AIV-P2-079) the header is
 * the workspace's: its tile and name, and "powered by Credalent" as the page's link in the accent.
 */
export function PortalFrame({
  header,
  preview,
  account,
  branding,
  children,
}: {
  header?: string;
  preview?: boolean;
  account?: boolean;
  branding?: BrandingView | null;
  children: ReactNode;
}) {
  const t = useTranslations();
  if (account)
    return (
      <div className="mx-auto flex w-full max-w-170 flex-col gap-6">
        {header && <p className="text-meta text-text-2">{header}</p>}
        {children}
      </div>
    );
  const mark = <Logo wordmark={t('shell.wordmark')} />;
  const content = (
    <>
      <header className={branding?.brandColor ? 'bg-agency text-on-agency' : 'border-b border-border bg-surface'}>
        {branding && !branding.brandColor && <BrandStrip accent={branding.accent} />}
        <div className="px-4 md:px-6">
          {branding ? (
            <div className={`${column} flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-4`}>
              <span className="flex items-center gap-3">
                <BrandTile
                  label={t('branding.logo.alt', { name: branding.name })}
                  initials={initials(branding.name)}
                  logoSrc={branding.logoSrc}
                  accent={branding.accent}
                  {...(branding.brandColor && { brand: 'inverse' as const })}
                />
                <b className="text-section font-bold">{branding.name}</b>
              </span>
              <span
                className={`flex flex-col gap-1 text-meta sm:items-end ${branding.brandColor ? '' : 'text-text-2'}`}
              >
                {header && <span>{header}</span>}
                {/* The accent marks the workspace's links only (ADR-016); in the preview the recruiter stays on their page. */}
                {preview ? (
                  <span className={branding.brandColor ? '' : ACCENT_TEXT[branding.accent]}>
                    {t('branding.preview.poweredBy')}
                  </span>
                ) : (
                  <Link
                    href="/"
                    className={`${branding.brandColor ? '' : ACCENT_TEXT[branding.accent]} rounded-control underline`}
                  >
                    {t('branding.preview.poweredBy')}
                  </Link>
                )}
              </span>
            </div>
          ) : (
            <div className={`${column} flex items-center justify-between gap-4 py-4`}>
              {/* In the preview the logo is not a link: the recruiter stays on their page. */}
              {preview ? (
                mark
              ) : (
                <Link href="/" className="shrink-0 rounded-control no-underline">
                  {mark}
                </Link>
              )}
              {header && <span className="text-meta text-text-2">{header}</span>}
            </div>
          )}
        </div>
      </header>
      {/* In the recruiter's preview the shell's own main and gutter already frame it: no second main#content. */}
      {preview ? (
        <div className={`${column} flex flex-col gap-6 py-6`}>{children}</div>
      ) : (
        <PageContainer as="main" id="content" tabIndex={-1}>
          <div className={`${column} flex flex-col gap-6`}>{children}</div>
        </PageContainer>
      )}
    </>
  );
  return (
    <BrandScope color={branding?.brandColor ?? null} onColor={branding?.onBrand ?? null}>
      {preview ? (
        <Card flush tone="page" data-accent={branding?.accent} contentClassName="flex flex-col text-text">
          {content}
        </Card>
      ) : (
        <div data-accent={branding?.accent} className="flex min-h-screen flex-col bg-bg text-text">
          {content}
        </div>
      )}
    </BrandScope>
  );
}

/** A link that opens nothing: expired, unknown, used up, or too many tries. No name of anyone or of the job. */
export function PortalGone({ message }: { message: string }) {
  const t = useTranslations('portal');
  return (
    <PortalFrame>
      <h1 className={portalTitle}>{t('pageTitle')}</h1>
      <p className="max-w-[62ch] text-lead leading-6 text-text-2">{message}</p>
    </PortalFrame>
  );
}

export function PortalPage({
  page,
  model,
  branding = null,
  afterSent = null,
}: {
  page: Page;
  model: PortalModel;
  /** The workspace's header (AIV-P2-079); null keeps Credalent's. */
  branding?: BrandingView | null;
  /** Shown under the thanks once sent: the link code's form when the account's email was not on file (AIV-P1-409). */
  afterSent?: ReactNode;
}) {
  const t = useTranslations('portal');
  const firstName = firstNameOf(page.candidateName) ?? '';
  const named = firstName ? 'yes' : 'no';
  // The recruiter's preview sits under the job's own H1 (AIV-P1-694).
  const Heading = model.preview ? 'h2' : 'h1';
  const sent = model.phase === 'sent' || model.phase === 'linkCode' || model.phase === 'linkRefused';
  // Only the recruiter's questions and practical facts (AIV-P2-163): nothing on the page is weighed as evidence.
  const questionsOnly = page.items.length === 0 && !page.confirmLogin;
  // AIV-P1-564: the skills asked for, and those on items with nothing given yet (a note is the candidate's account).
  const skills = page.items.reduce((sum, item) => sum + (item.skills?.length ?? 0), 0);
  // Open as the send counts it (`missingOf`): a note answers an item, though it counts zero.
  const waiting = new Set(missingOf(page, model.items, model.questions).items);
  // Everything "I have nothing to share" could decline (`openRest`): the items and the required work samples.
  const declinable = page.items.length + page.questions.filter((q) => q.required && q.type === 'work_sample').length;
  const open = page.items.reduce(
    (sum, item) => sum + (waiting.has(item.competencyId) ? (item.skills?.length ?? 0) : 0),
    0,
  );
  return (
    <PortalFrame
      header={t('header', { jobTitle: page.jobTitle })}
      preview={model.preview}
      account={model.account}
      branding={branding}
    >
      {model.preview && <Note>{t('previewNote', { named, firstName })}</Note>}
      <div className="flex flex-col gap-3">
        <Heading className={model.preview ? portalTitleInApp : portalTitle}>
          {questionsOnly
            ? t('headingQuestions', { named, firstName })
            : t('heading', {
                named,
                firstName,
                count: page.items.length + (page.confirmLogin ? 1 : 0),
                // Any competency or skill ask (AIV-P1-466, AIV-P1-564): not everything here is something she told us.
                told: page.items.some((item) => item.ask) || page.items.every((item) => item.link) ? 'no' : 'yes',
              })}
        </Heading>
        <p className="max-w-[62ch] text-lead leading-6 text-text-2">
          {t(
            !questionsOnly
              ? 'lead'
              : // A work sample a person reviews may count (AIV-P2-114), so the page never says it cannot.
                page.questions.some((q) => q.type === 'work_sample')
                ? 'leadQuestionsWork'
                : 'leadQuestions',
            { jobTitle: page.jobTitle },
          )}
        </p>
      </div>
      {!sent && (page.message || model.preview) && (
        <Card as="section" aria-labelledby="message" contentClassName="flex flex-col gap-2">
          <h2 id="message" className="font-display text-section text-text">
            {t('message')}
          </h2>
          <p className="max-w-[72ch] break-words whitespace-pre-line text-text">
            {page.message ?? t('messagePreview')}
          </p>
        </Card>
      )}
      {!sent && (
        <form
          ref={model.formRef}
          // AIV-P1-777: on Back the browser would refill the fields by itself, past the page's state, and a send would
          // leave them out.
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            model.onSend();
          }}
        >
          {/* AIV-P1-777: no typing before the page runs here, or it would be lost. A fieldset, not `inert`, so a screen
              reader still reads the request; `data-loading` keeps the controls' usual look meanwhile (styles.css). */}
          <fieldset
            disabled={!model.ready}
            data-loading={(!model.ready && !model.preview) || undefined}
            className="flex min-w-0 flex-col gap-6"
          >
            {/* AIV-P1-561: said before any file is chosen. */}
            {(!questionsOnly || page.questions.some((q) => FILE_TYPES.includes(q.type))) && (
              <Note>{t('noProprietary')}</Note>
            )}
            {skills > 0 && <p className="text-lead font-bold text-text">{t('skillsOpen', { count: open })}</p>}
            {page.items.map((item, i) => {
              const state = model.items[item.competencyId];
              return state ? <Item key={item.competencyId} n={i + 1} item={item} state={state} model={model} /> : null;
            })}
            {page.confirmLogin && <LoginItem n={page.items.length + 1} model={model} />}
            {page.questions.map((question, i) => {
              const state = model.questions[question.id];
              const n = page.items.length + (page.confirmLogin ? 1 : 0) + i + 1;
              return state ? (
                <QuestionCard key={question.id} n={n} question={question} state={state} model={model} />
              ) : null;
            })}
            {page.facts.length > 0 && (
              <PortalFacts
                n={page.items.length + (page.confirmLogin ? 1 : 0) + page.questions.length + 1}
                asks={page.facts}
                model={model}
              />
            )}
            <Note>{t('confidential')}</Note>
            <Note lead={t('noPenaltyLead')}>{t('noPenalty')}</Note>
            <p className="text-meta text-text-2">
              {t('aiDisclosure')} {/* The recruiter's preview has no links, as its header has none. */}
              {!model.preview && (
                <Link href="/privacy" target="_blank" rel="noopener" className="underline underline-offset-3">
                  {t('privacyLink')}
                </Link>
              )}
            </p>
            {model.linkConsent !== null && (
              <Checkbox
                className="min-h-11"
                label={t('linkConsent')}
                checked={model.linkConsent}
                onChange={(event) => model.onLinkConsent(event.target.checked)}
              />
            )}
            {!model.preview && <DeclineRest rest={model.rest} all={model.rest.open === declinable} />}
            {!model.preview && <Actions model={model} />}
          </fieldset>
        </form>
      )}
      {/* Mounted with the page: a status region that mounts with its text already in it is often not announced. */}
      <SuccessBanner>{sent && t('done', { named, firstName, jobTitle: page.jobTitle })}</SuccessBanner>
      {sent && <p className="max-w-[62ch] text-text-2">{t('doneNext')}</p>}
      {sent && afterSent}
      {!sent && <Trust />}
      <LeaveDialog
        open={model.guard.asking}
        onKeepEditing={model.guard.onKeepEditing}
        onDiscard={model.guard.onDiscard}
      />
    </PortalFrame>
  );
}

/**
 * A link whose request was answered (AIV-P1-042): what was sent has gone to the hiring team, and the candidate may ask
 * for it to be deleted, confirmed first. Nothing of what was sent is shown again. With nothing left of what a send needs
 * (an item, a required question) it was deleted; with nothing left otherwise, nothing may have been sent (AIV-P2-233).
 */
export function PortalSent({ page, model, branding }: { page: Page; model: SentModel; branding: BrandingView | null }) {
  const t = useTranslations('portal');
  const { phase } = model;
  const nothingLeft = page.answers.length === 0 && page.questionAnswers.length === 0 && !page.login;
  const deleted =
    phase === 'deleted' || (nothingLeft && (page.items.length > 0 || page.questions.some((q) => q.required)));
  const problem = phase === 'failed' || phase === 'limited' || phase === 'gone';
  return (
    <PortalFrame header={t('header', { jobTitle: page.jobTitle })} branding={branding}>
      <div className="flex flex-col gap-3">
        <h1 className={portalTitle}>{t('sentHeading')}</h1>
        <p className="max-w-[62ch] text-lead leading-6 text-text-2">{t('sentLead', { jobTitle: page.jobTitle })}</p>
      </div>
      {!deleted && !nothingLeft && (
        <Card contentClassName="flex flex-col gap-3">
          <p className="max-w-[62ch]">{t('deleteLead', { jobTitle: page.jobTitle })}</p>
          {phase === 'confirming' || phase === 'deleting' ? (
            <fieldset className="flex flex-col gap-3">
              <legend className="mb-3 font-bold">{t('deleteConfirm')}</legend>
              <ButtonRow
                cancel={
                  <Button variant="ghost" size="large" onClick={model.onCancel}>
                    {t('deleteNo')}
                  </Button>
                }
                main={
                  /* Not `disabled` while busy, so focus stays on the button; the hook makes a second press a no-op. */
                  <Button
                    variant="primary"
                    size="large"
                    aria-busy={phase === 'deleting' || undefined}
                    // Shown at once, near the button pressed: a double click must not delete (AIV-P1-767).
                    {...onePress(model.onConfirm)}
                  >
                    {phase === 'deleting' ? t('deleting') : t('deleteYes')}
                  </Button>
                }
              />
            </fieldset>
          ) : (
            <div>
              <Button variant="secondary" size="large" onClick={model.onAsk}>
                {t('delete')}
              </Button>
            </div>
          )}
          <output className="block text-meta empty:hidden">
            {problem && (
              <span className="flex items-start gap-2 text-err-text">
                <InfoIcon />
                {/* A failed delete rolled everything back (AIV-P1-405): nothing was changed. */}
                {t(phase === 'failed' ? 'deleteFailed' : phase)}
              </span>
            )}
          </output>
        </Card>
      )}
      {/* Mounted with the page: a status region that mounts with its text already in it is often not announced. */}
      <SuccessBanner>{deleted && t('deleted')}</SuccessBanner>
      {nothingLeft && !deleted && <p>{t('nothingToDelete')}</p>}
      {/* The evidence module never holds them, so the page knows they were asked, not whether any were given. */}
      {page.facts.length > 0 && (
        <p className="max-w-[62ch] text-text-2">{t('factsStay', { jobTitle: page.jobTitle })}</p>
      )}
    </PortalFrame>
  );
}

function Item({
  n,
  item,
  state,
  model,
}: {
  n: number;
  item: Page['items'][number];
  state: ItemState;
  model: PortalModel;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const id = useId();
  const disabled = model.preview;
  const { upload } = state;
  const status =
    upload.phase === 'uploading'
      ? t('files.uploading', { percent: upload.percent })
      : upload.phase === 'checking'
        ? t(upload.slow ? 'files.stillChecking' : 'portal.checking')
        : state.fileId
          ? t('portal.uploaded')
          : null;
  const error = state.tooLarge ? t('portal.tooLarge') : upload.phase === 'error' ? t(`files.${upload.message}`) : null;
  const claim = item.listedProfile ? t('portal.listedProfile.claim', { login: item.claim }) : item.claim;
  // Nothing given at a send (AIV-P2-165): the link field, the item's first, carries the mark and the error line.
  const missing = model.missing.items.includes(item.competencyId);
  return (
    <Card as="section" aria-labelledby={`${id}-title`} contentClassName="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <Tile>
          <FileText className="size-4.5" />
        </Tile>
        <h2 id={`${id}-title`} className="font-display text-section text-text">
          {/* A claim on two competencies is one item naming both (AIV-P1-172). */}
          {item.listedProfile
            ? t('portal.listedProfile.title', { n })
            : item.link
              ? t('portal.linkItem.title', { n })
              : item.names.length
                ? t('portal.item', { n, name: format.list(item.names, { type: 'conjunction' }) })
                : t('portal.itemUnnamed', { n })}
        </h2>
      </div>
      {item.link ? (
        // A CV link Credalent could not open (AIV-P1-500): her own link, shown back to her; no claim is quoted.
        <p>
          <span className="text-text-2">{t('portal.linkItem.claim')}</span>{' '}
          <span className="font-mono break-all">{item.claim}</span>
        </p>
      ) : item.ask && !item.claim ? null : item.ask ? (
        // A competency ask (AIV-P1-455) is the job's own words, never hers: stated plainly, with no "in your words" mark.
        <p>
          <span className="text-text-2">{t('portal.askedFor')}</span> {item.claim}
        </p>
      ) : (
        <p>
          <span className="text-text-2">{t('portal.toldUs')}</span>{' '}
          {/* A candidate's own claim is quoted plainly with an amber chip, never highlighted (design system, AGENTS.md 1.6). */}
          <q>{claim}</q> <ProvenanceTag provenance="claim" label={t('portal.claimSource')} />
        </p>
      )}
      {item.skills && (
        <ul aria-label={t('portal.skillsAsked')} className="flex flex-col gap-1">
          {item.skills.map((skill) => (
            <li key={skill.name}>
              <b className="font-bold">{skill.name}</b>
              {': '}
              {skill.ask}
            </li>
          ))}
        </ul>
      )}
      {item.asksFor && (
        <p className="font-bold">{t('portal.asksFor', { what: t(`evidenceRequests.asksFor.${item.asksFor}`) })}</p>
      )}
      <p className="text-text-2">
        {t(
          item.listedProfile
            ? 'portal.listedProfile.note'
            : item.link
              ? 'portal.linkItem.note'
              : item.ask
                ? 'portal.askGuidance'
                : 'portal.guidance',
        )}
      </p>
      {/* AGENTS.md 1.6: only work someone can inspect sits under its heading; what they say about it is a group apart. */}
      <div
        role={item.listedProfile ? undefined : 'group'}
        aria-labelledby={item.listedProfile ? undefined : `${id}-inspect`}
        className="flex flex-col gap-4"
      >
        {!item.listedProfile && (
          <h3 id={`${id}-inspect`} className="text-card text-text">
            {t('portal.inspectable')}
          </h3>
        )}
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-link`}>{t('portal.link')}</Label>
          <Input
            id={`${id}-link`}
            type="url"
            inputMode="url"
            maxLength={2048}
            placeholder={t('portal.linkPlaceholder')}
            className="min-h-11"
            disabled={disabled}
            aria-invalid={missing || undefined}
            aria-describedby={missing ? `${id}-missing` : undefined}
            value={state.link}
            onChange={(event) => model.onLink(item.competencyId, event.target.value)}
          />
          {missing && (
            <FieldError id={`${id}-missing`}>
              {t(item.listedProfile ? 'portal.listedProfile.missing' : 'portal.itemMissing')}
            </FieldError>
          )}
        </div>
        {!item.listedProfile && (
          <FilePicker
            label={t('files.upload')}
            hint={t('files.limits.evidence')}
            dropText={t('portal.drop')}
            accept={model.accept}
            disabled={disabled || upload.phase === 'uploading' || upload.phase === 'checking'}
            progress={upload.phase === 'uploading' ? upload.percent : null}
            status={status}
            error={error}
            onSelect={([file]) => file && model.onFile(item.competencyId, file)}
          />
        )}
      </div>
      {!item.listedProfile && (
        <fieldset aria-labelledby={`${id}-told`} className="flex min-w-0 flex-col gap-2">
          <h3 id={`${id}-told`} className="text-card text-text">
            {t('portal.toldGroup')}
          </h3>
          <Label htmlFor={`${id}-note`}>{t('portal.note')}</Label>
          <Textarea
            id={`${id}-note`}
            rows={3}
            maxLength={NOTE_MAX}
            aria-describedby={`${id}-note-hint`}
            disabled={disabled}
            value={state.note}
            onChange={(event) => model.onNote(item.competencyId, event.target.value)}
          />
          <p id={`${id}-note-hint`} className="text-meta text-text-2">
            {t('portal.noteHint')}
          </p>
        </fieldset>
      )}
      <Checkbox
        className="min-h-11 border-t border-border pt-3"
        label={t('portal.interview')}
        disabled={disabled}
        checked={state.interview}
        onChange={(event) => model.onInterview(item.competencyId, event.target.checked)}
      />
    </Card>
  );
}

function LoginItem({ n, model }: { n: number; model: PortalModel }) {
  const t = useTranslations('portal.login');
  const id = useId();
  return (
    <Card as="section" aria-labelledby={`${id}-title`} contentClassName="flex flex-col gap-4">
      <h2 id={`${id}-title`} className="font-display text-section text-text">
        {t('title', { n })}
      </h2>
      {model.login ? (
        <output className="flex items-center gap-2">
          <ShieldCheck aria-hidden="true" />
          {t('proven', { login: model.login })}
        </output>
      ) : (
        <>
          <p className="text-text-2">{t('note')}</p>
          <Button
            type="button"
            variant="secondary"
            className="self-start"
            disabled={
              model.preview ||
              model.phase === 'saving' ||
              model.phase === 'sending' ||
              Object.values(model.items).some((i) => i.upload.phase === 'uploading' || i.upload.phase === 'checking')
            }
            onClick={model.onProve}
          >
            {t('signIn')}
          </Button>
          {model.proofMessage && <output className="block">{t(model.proofMessage)}</output>}
        </>
      )}
    </Card>
  );
}

/** Declines everything still open in one press (AIV-P1-783); nothing is sent until she sends it. */
function DeclineRest({ rest, all }: { rest: PortalModel['rest']; all: boolean }) {
  const t = useTranslations('portal.rest');
  const { open, declined, onDecline } = rest;
  return (
    <div className="flex flex-col items-start gap-2">
      {/* A page's one thing has its own tick already. */}
      {(open > 1 || (open > 0 && !all)) && (
        <Button size="wrap" onClick={onDecline}>
          {t('decline', { count: open, all: all ? 'yes' : 'no' })}
        </Button>
      )}
      {/* Mounted with the page, so the change is announced. */}
      <output className="block text-meta text-text-2 empty:hidden">
        {open === 0 && declined > 0 && t('declined', { count: declined })}
      </output>
    </div>
  );
}

function Actions({ model }: { model: PortalModel }) {
  const t = useTranslations('portal');
  const { phase } = model;
  const problem =
    phase === 'incomplete' ||
    phase === 'invalid' ||
    phase === 'failed' ||
    phase === 'limited' ||
    phase === 'gone' ||
    phase === 'questionsMissing' ||
    phase === 'factsInvalid';
  return (
    <div className="flex flex-col gap-3">
      <ButtonRow
        secondary={
          <Button variant="ghost" size="large" aria-busy={phase === 'saving' || undefined} onClick={model.onSave}>
            {phase === 'saving' ? t('saving') : t('save')}
          </Button>
        }
        main={
          /* Not `disabled` while busy, so focus stays on the button; the hook makes a second press a no-op. */
          <Button type="submit" variant="primary" size="large" aria-busy={phase === 'sending' || undefined}>
            {phase === 'sending' ? t('sending') : t('send')}
          </Button>
        }
      />
      <output className="block text-meta text-text-2 empty:hidden">
        {phase === 'saved' && t(model.account ? 'savedAccount' : 'saved')}
        {/* AIV-P1-777: the facts go only with the send (the shortcut in usePortalController). */}
        {phase === 'saved' && JSON.stringify(model.facts) !== JSON.stringify(NO_DETAILS) && ` ${t('savedFacts')}`}
        {phase === 'answered' && t('answered')}
        {problem && (
          <span className="flex items-start gap-2 text-err-text">
            <InfoIcon />
            {t(
              phase === 'questionsMissing'
                ? 'questions.missing'
                : phase === 'factsInvalid'
                  ? 'facts.invalid'
                  : phase === 'gone' && model.account
                    ? 'goneAccount'
                    : phase,
            )}
          </span>
        )}
      </output>
    </div>
  );
}

/** The artboard's three reassurances under the form. */
function Trust() {
  const t = useTranslations('portal.trust');
  const lines = [
    ['private', Lock],
    ['region', ShieldCheck],
    ['delete', Trash2],
  ] as const;
  return (
    <ul className="grid gap-4 sm:grid-cols-3">
      {lines.map(([key, Icon]) => (
        <li key={key} className="flex items-center gap-3 text-meta text-text-2">
          <Tile>
            <Icon className="size-4.5" />
          </Tile>
          {t(key)}
        </li>
      ))}
    </ul>
  );
}

export function InfoIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="mt-px size-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.5v.5" />
    </svg>
  );
}
