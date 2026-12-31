'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Card, Chain, EvidenceHighlight, NeedLevelBar, StatusBadge } from '@credalent/ui';
import { useRef, useState, type MouseEvent } from 'react';
import type { ReadingView } from '../domain/codeReading.ts';
import type { DuplicateView } from '../domain/duplicates.ts';
import type { ContradictionView } from '../domain/contradictions.ts';
import type { EvidenceCard, SourceNoteView } from '../domain/evidenceCards.ts';
import type { NeedRow } from '../domain/needs.ts';
import { competencyAnchor, evidenceAnchor } from '../domain/profile.ts';
import { CodeReadings } from './CodeReadings.tsx';
import { Contradiction, ContradictionDialog } from './Contradictions.tsx';
import { DuplicateNotes, ResolveDialog } from './DuplicateNotes.tsx';
import { icon } from './icon.tsx';
import { SourceChipLink } from './SourceChipLink.tsx';
import type { Finding } from '../domain/history.ts';
import { FindingLines, LimitLine, Standing } from './Standing.tsx';

// Deviation AIV-P2-117: reference answers sit beside only the cited claim they concern. The artboard has no reference detail.
// AIV-P1-045: "Competency by competency" of the Candidate artboard (docs/01-design/artboards/Candidate.dc.html): the
// heading and intro, then one row per competency, heaviest first: name and weight, strength, provenance tag, the cited
// text highlighted, source chips and the "Limit:" line.
// Deviations, each for a rule, the data or a later ticket:
// - AIV-P1-257 (owner's word, 4 Dec 2026): each competency is collapsed to its name, weight, strength and provenance
//   until its name, a button, is pressed; the artboard draws every competency open. A link to a cited item or to the
//   competency opens it. Which are open is held here only: never in the address or browser storage (AGENTS.md 1.2).
//   A competency with nothing cited has nothing to open, so its name is not a button; there is no "Expand all";
// - the body is each cited item's excerpt on its own line, highlighted whole, not a sentence with phrases highlighted
//   inside it: the evidence contract holds the exact words a score rests on (AIV-P1-024), and nothing writes a
//   sentence around them;
// - a competency the assessment cites nothing for says "No evidence is cited for this competency yet.", with no
//   strength or tag: the artboard draws no such row (AGENTS.md 1.6: a gap to close, never a reason to reject);
// - AIV-P1-275: a competency citing an item in a contradiction nobody resolved carries the shared StatusBadge
//   "Contradiction: check" on its row, both sides still cited below; the artboard draws no contradiction state;
// - AIV-P2-063: a flagged pair (Contradictions.tsx) is on the card, open or closed: both sources, "Contradiction
//   flagged: needs a person’s check", what it does to the score, and "Resolve"; once resolved, which source stands. It
//   takes the row badge's place. Neither Candidate nor R-Candidate draws it;
// - only an item behind the proven level is highlighted. The artboard highlights "cut cost per request by 40%" on a row
//   that rests on a claim; here a claim is never highlighted, whatever its strength (AGENTS.md 1.6);
// - an item whose strength or provenance differs from the row's (the strongest proven item's) carries its own
//   strength and tag beside it, which the artboard, with one item a row, does not draw: no item borrows a stronger
//   label;
// - a claim shows its stored strength on the shared StrengthMeter, the label Compare shows for the same line, with
//   "Claim, not yet shown in work" as neutral text, not the artboard's warning-coloured pill, which read as a failed
//   check (AIV-P1-165 §10, §11). The row still says it is a claim and that it counts zero (AGENTS.md 1.6);
// - a row states its limit once: a claim-only row the one claim line, any other row its cited items' limits on one
//   line, where the artboard and the ticket drew one "Limit:" line per limit (AIV-P1-165 §11);
// - "Awaiting live defence" (the ticket's Gherkin and the artboard) reads "To check in interview": the catalogue's one
//   label for that provenance (`evidence.provenance`), shared with the rubric and the gallery;
// - "checked 12 Nov" (Gherkin and artboard) carries the year, "checked 12 Nov 2026": the catalogue's one short date
//   format;
// - "Commit history, checked …" is text where the artboard draws a link: a check has no page of its own to open;
// - AIV-P1-043's "Cited reasons link to evidence" names the "Retrieval and evaluation" card; the phrase scrolls to the
//   first card that cites its item, since one item can back two competencies and the citation names only the item;
// - a source with no address and no uploaded file (a reference call, interview notes) is text, not a link: there is
//   nothing to open. A source backed by an uploaded file is a link for admins and recruiters only, and only where a
//   storage account is configured; a hiring owner or interviewer reads its name (AGENTS.md 1.9);
// - "Unusual content in this source" notes are listed under the rows, each with its quoted excerpt and citation: the
//   ticket's deliverable, which the artboard does not draw. Neutral ink, no highlighter, no action. Text hidden in the
//   file is one line per source with a count and no excerpt, so a layout quirk never reads as an accusation (AIV-P1-165);
// - the section is full width, not beside a right column: "Needs live verification" sits under it (AIV-P1-113), and
//   then "Interview history and score changes" and "Across your roles" (AIV-P1-046);
// - the padding is the shared Card's 16 px, not 20 px, and a competency name is the 16 px card size, not 15 px:
//   @credalent/ui and the tokens have neither;
// - AIV-P1-118: a repository Credalent read from the GitHub profile a CV links reads "github.com/…/rag-notebook · from
//   the GitHub profile in the CV": the artboard draws no such chip (AIV-P1-112 added those reads). The suffix is plain
//   ink in the sans face, inside the link and not underlined; the path stays mono and underlined as drawn;
// - "Also submitted by another applicant" (AIV-P1-133, DuplicateNotes) sits under the source chips of a card that
//   cites a flagged source, for admins and recruiters: the artboard draws no such note.
// - AIV-P1-264, board S.4 (docs/01-design/artboards/SimpleCandidate.dc.html): headed "The proof behind it" in the right
//   column. It keeps one collapsed row per competency with its cited items, each with its source and
//   provenance tag, not the board's flat list of items behind one "Show" button: an item is read with the competency
//   it backs. A corroborated item's tag reads "Confirmed by a second source" where the board writes "Verified": the
//   catalogue's one label, and no other item is called verified (AGENTS.md 1.6);
// - AIV-P1-251: a CV role reads with its dates after it ("Test Automation Lead · Mar 2022 – Present"), each its own
//   excerpt, marked like the role (a claim stays plain), and each page among the source chips: the artboard draws no role.
// - AIV-P1-473: an interviewer's Not shown reads "Interview finding · Not shown in Round 1" with the note quoted and
//   attributed, under the row's items, and beside a claim "It no longer counts towards “up to N”": the artboard draws
//   no finding. A row with only a finding opens like any other;
// - AIV-P1-783: a competency the candidate said they cannot share evidence for reads "Not shared by the candidate", in
//   neutral ink: it is no mark against them and lowers no score.

const linkIcon = icon(
  <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
);
const chevron = (open: boolean) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className={`size-4 flex-none ${open ? 'rotate-90' : 'rtl:rotate-180'}`}
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="m9 6 6 6-6 6" />
  </svg>
);
const noteIcon = icon(
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 11v5M12 8h.01" />
  </>,
);

/** The shared Score bar at competency size: solid to what evidence backs, hatched to what claims reach (AGENTS.md 1.6). */
function LevelBar({ row }: { row: NeedRow }) {
  const t = useTranslations();
  const { proven, claimed, needed } = row;
  return (
    <NeedLevelBar
      proven={proven}
      claimed={claimed}
      needed={needed}
      text={t('decisionPack.overview.cell', { proven, upTo: claimed })}
      label={t('score.levelBar', { proven, claimed, needed: t('proficiency.level', { level: needed }), levels: 5 })}
      unavailableLabel={t('score.unavailable')}
    />
  );
}

/**
 * One item's Chain: what was cited, where it was read, and, only when `shown` says a second independent source confirms
 * it, "Verified". Nothing else is ever called verified (AGENTS.md 1.6).
 */
function ItemChain({
  item,
  source,
  lead,
}: {
  item: EvidenceCard['items'][number];
  /** Null when the highlight's own source line already names it: a source is shown once. */
  source: string | null;
  lead: EvidenceCard['lead'];
}) {
  const t = useTranslations();
  const provenance = (item.own ?? lead)?.provenance;
  const word = provenance === 'claim' || provenance === 'awaiting-defence';
  return (
    <Chain
      className="basis-full"
      label={t('candidateProfile.chain.label')}
      verified={provenance === 'corroborated'}
      nodes={[
        {
          caption: t(word ? 'candidateProfile.chain.claim' : 'candidateProfile.chain.cited'),
          line: t(word ? 'candidateProfile.chain.claimLine' : 'candidateProfile.chain.citedLine'),
        },
        { caption: t('candidateProfile.chain.source'), line: source ?? t('candidateProfile.chain.sourceAbove') },
        { caption: t('candidateProfile.chain.verified'), line: t('candidateProfile.chain.verifiedLine') },
      ]}
    />
  );
}

export function EvidenceCards({
  cards,
  notes,
  resolve,
  contradictions,
  target = '',
  onTargetClosed,
  findings = new Map(),
  upTo = null,
  needs = [],
  readings = {},
}: {
  cards: EvidenceCard[];
  /** Each competency's Not shown findings (`findingsOf` of the score history), AIV-P1-473. */
  findings?: ReadonlyMap<string, readonly Finding[]> | undefined;
  /** The candidate's "up to N if claims hold" now; null when not scored. */
  upTo?: number | null | undefined;
  /** Each competency's levels (AgainstNeed's rows): the shared bar beside its name, solid to the proven level. */
  needs?: readonly NeedRow[] | undefined;
  notes: SourceNoteView[];
  /** The AI readings of the candidate's code by competency id (AIV-P1-195). */
  readings?: Readonly<Record<string, readonly ReadingView[]>> | undefined;
  /** "Resolve" on a duplicate note; absent, the notes offer no action. */
  resolve?: DuplicateView | undefined;
  /** "Resolve" on a flagged contradiction; absent, the member may not resolve it. */
  contradictions?: ContradictionView | undefined;
  /** The element id a link names (the address's #fragment): its competency is opened, so the citation is reachable. */
  target?: string | undefined;
  /** The competency holding `target` was closed by hand: the page drops the fragment, so the same link opens it again. */
  onTargetClosed?: (() => void) | undefined;
}) {
  const t = useTranslations();
  // An item backing two competencies is drawn on both rows; only the first carries the id a cited phrase scrolls to.
  const anchored = new Map(cards.toReversed().flatMap((card) => card.items.map((i) => [i.id, card.competencyId])));
  const levels = new Map(needs.map((row) => [row.competencyId, row]));
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [followed, setFollowed] = useState('');
  // A new link target opens its competency during this render, before the page scrolls to it; pressing the name still
  // closes it afterwards.
  const holder = cards.find(
    (card) =>
      competencyAnchor(card.competencyId) === target ||
      card.items.some((i) => evidenceAnchor(i.id) === target && anchored.get(i.id) === card.competencyId),
  )?.competencyId;
  if (target !== followed) {
    setFollowed(target);
    if (holder) setOpen(new Set(open).add(holder));
  }
  const toggle = (id: string) => {
    // Closing the competency a link opened: without this the address still names it, and the same link does nothing.
    if (open.has(id) && id === holder) onTargetClosed?.();
    setOpen((was) => new Set(was.has(id) ? [...was].filter((v) => v !== id) : [...was, id]));
  };
  // The dialog has no trigger, so focus goes back by hand to the "Resolve" button that opened it.
  const opener = useRef<HTMLElement | null>(null);
  const onResolve =
    resolve &&
    ((flagId: string, event: MouseEvent<HTMLElement>) => {
      opener.current = event.currentTarget;
      resolve.onOpenChange(flagId, true);
    });
  const onContradiction =
    contradictions &&
    ((comparisonId: string, event: MouseEvent<HTMLElement>) => {
      opener.current = event.currentTarget;
      contradictions.onOpenChange(comparisonId, true);
    });
  const returnFocus = (event: Event) => {
    if (!opener.current?.isConnected) return;
    event.preventDefault();
    opener.current.focus();
  };
  // A CV role and its dates are two cited spans of one line, so they share one source line.
  const cited = (item: EvidenceCard['items'][number]) => {
    const text = item.date ? `${item.excerpt} · ${item.date}` : item.excerpt;
    if (!item.highlighted) return text;
    const at = item.excerpt.length + 3;
    return (
      <EvidenceHighlight
        text={text}
        citations={[
          { start: 0, end: item.excerpt.length, sourceId: item.id },
          ...(item.date ? [{ start: at, end: text.length, sourceId: item.id }] : []),
        ]}
        markLabel={t('candidateProfile.markLabel')}
        // SAFETY: no source, no highlight: an item with none renders as plain text and never looks verified (AGENTS.md 1.6).
        source={item.source ?? ''}
      />
    );
  };
  return (
    <Card>
      <section aria-labelledby="evidence" className="flex flex-col">
        <div className="flex flex-col gap-1 pb-4">
          <h2 id="evidence" tabIndex={-1} className="scroll-mt-6 font-display text-section text-text">
            {t('evidenceProfile.simple.proof')}
          </h2>
        </div>
        {cards.map((card) => {
          const shown = open.has(card.competencyId);
          const found = findings.get(card.competencyId) ?? [];
          const read = readings[card.competencyId] ?? [];
          // A reading that found a level opens with the card; any other state is said without opening anything.
          const readLevels = read.filter((r) => r.state === 'read');
          const empty = card.items.length === 0 && found.length === 0 && readLevels.length === 0;
          const flagged = card.pairs?.some((pair) => !pair.resolved);
          const row = levels.get(card.competencyId);
          return (
            <article
              key={card.competencyId}
              // Named by the competency alone: the heading's button says "Show the evidence for …".
              aria-label={card.name}
              className="-mx-6 flex flex-col gap-3 border-t border-border px-6 py-5 last:pb-1 max-sm:-mx-4 max-sm:px-4"
            >
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <h3
                  id={competencyAnchor(card.competencyId)}
                  tabIndex={-1}
                  className="flex flex-[1_1_200px] scroll-mt-6 flex-wrap items-center gap-x-2 text-card text-text"
                >
                  {empty ? (
                    card.name
                  ) : (
                    <button
                      type="button"
                      aria-expanded={shown}
                      aria-label={t(shown ? 'candidateProfile.hideEvidence' : 'candidateProfile.showEvidence', {
                        competency: card.name,
                      })}
                      onClick={() => toggle(card.competencyId)}
                      className="-ms-1 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control px-1 text-start hover:underline pointer-coarse:min-h-11"
                    >
                      {chevron(shown)}
                      {card.name}
                    </button>
                  )}{' '}
                  <span className="text-meta font-normal text-text-2 tabular-nums">
                    {t('candidateProfile.weight', { weight: card.weightPercent })}
                  </span>
                </h3>
                {card.lead && <Standing {...card.lead} />}
                {/* SAFETY: solid to the proven level only; a claim is the hatched range and counts zero (AGENTS.md 1.6). */}
                {row && <LevelBar row={row} />}
                {/* Icon, words and colour together (DESIGN.md); both sides stay cited below until a person resolves it. */}
                {card.contradiction && !flagged && (
                  <StatusBadge status="contradiction" label={t('candidateProfile.contradictionCheck')} />
                )}
              </div>
              {row?.notShared && (
                <StatusBadge className="self-start" status="informational" label={t('candidateProfile.notShared')} />
              )}
              {card.items.length === 0 && !card.pairs && read.length === 0 && (
                <p className="text-body text-text-2">{t('candidateProfile.noEvidence')}</p>
              )}
              <CodeReadings readings={shown ? read : read.filter((r) => r.state !== 'read')} />
              {/* SAFETY: outside the collapsed part: a flagged source is never out of sight (AIV-P2-063). */}
              {card.pairs?.map((pair) => (
                <Contradiction key={pair.comparisonId} pair={pair} onResolve={onContradiction} />
              ))}
              {shown && found.length > 0 && <FindingLines findings={found} claims={card.claims} upTo={upTo} />}
              {shown && (card.items.length > 0 || card.sources.length > 0) && (
                <>
                  <ul className="flex max-w-[72ch] flex-col gap-2 text-body text-text">
                    {card.items.map((item) => {
                      const first = anchored.get(item.id) === card.competencyId;
                      return (
                        <li
                          key={item.id}
                          id={first ? evidenceAnchor(item.id) : undefined}
                          // A link to the cited item moves focus here (useHashTarget).
                          tabIndex={first ? -1 : undefined}
                          className="flex scroll-mt-6 flex-wrap items-center gap-x-3 gap-y-1 rounded-xs"
                        >
                          {/* SAFETY: the highlighter marks only what the proven level rests on; a claim stays plain (AGENTS.md 1.6). */}
                          <span>{cited(item)}</span>
                          {/* SAFETY: an item weaker than the row's lead says so itself; it never reads under the lead's tag. */}
                          {item.own && <Standing {...item.own} under={card.lead} />}
                          {item.answers?.map((answer) => (
                            <span key={answer} className="text-meta text-text-2">
                              {t(`references.${answer}`)}
                            </span>
                          ))}
                          {item.countedFor && (
                            <span className="text-meta text-text-2">
                              {t('candidateProfile.sameLine', { competency: item.countedFor })}
                            </span>
                          )}
                          {item.source && (
                            <ItemChain item={item} source={item.highlighted ? null : item.source} lead={card.lead} />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {card.sources.length > 0 && (
                    <ul
                      aria-label={t('candidateProfile.sources')}
                      className="flex flex-wrap gap-x-5 gap-y-2 font-mono text-meta text-text-2"
                    >
                      {card.sources.map((chip) => (
                        <li key={chip.key} className="inline-flex items-center gap-2">
                          {linkIcon}
                          <span>
                            <SourceChipLink chip={chip} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {card.duplicates && <DuplicateNotes notes={card.duplicates} onResolve={onResolve} />}
                  <LimitLine card={card} />
                </>
              )}
            </article>
          );
        })}
        {notes.length > 0 && (
          <ul className="-mx-6 flex flex-col gap-3 border-t border-border px-6 pt-5 pb-1 max-sm:-mx-4 max-sm:px-4">
            {notes.map((note) => (
              // Neutral ink with an icon and the words: a note is not a warning and changes no score (AGENTS.md 1.5).
              <li key={note.key} className="flex flex-col gap-1 text-body text-text">
                <span className="inline-flex items-center gap-2 font-normal">
                  {noteIcon}
                  {t('evidence.unusualContent.title')}
                </span>
                {note.hidden ? (
                  <p className="font-mono text-meta text-text-2">
                    {t('candidateProfile.noteHidden', { citation: note.citation, count: note.hidden })}
                  </p>
                ) : (
                  <figure className="flex flex-col gap-1">
                    <blockquote className="max-w-[72ch] border-s-2 border-border-strong ps-3">
                      {note.excerpt}
                    </blockquote>
                    <figcaption className="font-mono text-meta text-text-2">{note.citation}</figcaption>
                  </figure>
                )}
              </li>
            ))}
          </ul>
        )}
        {/* One dialog for the view: a flag on two cards opens it once (AIV-P1-133). */}
        {resolve && <ResolveDialog view={resolve} onCloseAutoFocus={returnFocus} />}
        {contradictions && (
          <ContradictionDialog
            view={contradictions}
            pairs={cards.flatMap((card) => card.pairs ?? [])}
            onCloseAutoFocus={returnFocus}
          />
        )}
      </section>
    </Card>
  );
}
