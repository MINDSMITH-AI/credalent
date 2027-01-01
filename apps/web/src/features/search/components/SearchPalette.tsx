'use client';

// AIV-P1-049: the top-bar search, from the Desk and Main artboards' search field (docs/01-design/artboards/Desk.dc.html).
// No artboard draws the results. Deviations:
// - the field is a button that looks like the artboard's field and opens a palette (the shared Dialog) with the real
//   search box: one keyboard path; "/", Cmd+K and Ctrl+K open it, and the hint reads "/ or ⌘K" (AIV-P1-494) as plain
//   text, not the R-Desk artboard's "⌘ K" chip;
// - "jobs" replaces the artboard's "roles": the catalogue never calls a job a role;
// - the field's text is text-2, not the artboard's placeholder text-3: it is a button's label, which must meet 4.5:1;
// - results are links in headed lists: Tab reaches each, Enter in the box opens the first (native elements, no
//   hand-made listbox), so the Evidence result is reached with Tab, not the arrow keys the ticket names.
// AIV-P1-358: under 768 px the field is an icon button (its words stay as its accessible name).
// AIV-P1-162's Evidence group (no artboard draws it either): each result is a link holding whose evidence and its
// source label, the item's own excerpt (two lines at most) with the query's words marked by the highlighter where
// DESIGN.md allows it (never on a claim or the name), and the shared ProvenanceTag, so a claim reads as a claim.
import { useTranslations } from '@credalent/i18n/react';
import { Dialog, EvidenceHighlight, Input, Label, ProvenanceTag } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { useId } from 'react';
import { ApartLine } from '@/features/ranking';
import { evidenceMarks, MAX_PER_GROUP, resultHrefs, type SearchView } from '../domain/search.ts';

const icon = (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className="size-4 shrink-0 text-text-3"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </svg>
);

const result =
  'flex min-h-11 items-center rounded-control px-3 py-2 font-bold text-text pointer-coarse:min-h-11 ' +
  'hover:bg-surface-subtle';

/** Text with the given spans marked by the highlighter. */
const marked = (
  text: string,
  spans: { start: number; end: number }[],
  itemId: string,
  markLabel: string,
  source: string,
) => (
  <EvidenceHighlight
    text={text}
    citations={spans.map((span) => ({ ...span, sourceId: itemId }))}
    markLabel={markLabel}
    source={source}
  />
);

export function SearchPalette({ view }: { view: SearchView }) {
  const t = useTranslations('search');
  const tAll = useTranslations();
  const id = useId();
  const { jobs, candidates, evidence } = view.results;
  const evidenceUnavailable = view.evidenceStatus === 'unavailable';
  const query = view.query.trim();
  const found = resultHrefs(view.results).length;
  // Evidence is cut at the same number per group and cannot say whether more matched, so a full group says "First" too.
  const capped = view.results.more || evidence.length >= MAX_PER_GROUP;
  const announcement =
    view.status === 'searching'
      ? t('searching')
      : view.status === 'error'
        ? t('error')
        : view.status === 'done'
          ? found > 0
            ? t(capped ? 'firstFound' : 'found', { count: found })
            : view.evidenceStatus === 'searching'
              ? t('searching')
              : t('nothing', { query })
          : '';
  return (
    <Dialog
      open={view.open}
      onOpenChange={view.onOpenChange}
      title={t('title')}
      closeLabel={t('close')}
      // Anchored near the top, not centred, so the box stays put while results come and go.
      className="sm:mt-16 sm:max-h-[calc(100%-4rem)] sm:self-start"
      // Typing goes straight into the box, whether opened from the field or with "/".
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        document.getElementById(`${id}-input`)?.focus();
      }}
      trigger={
        <button
          type="button"
          className="flex h-11 w-full min-w-0 items-center gap-2 max-md:w-11 max-md:justify-center max-md:px-0 pointer-coarse:max-md:w-11 rounded-control border border-field-border bg-surface px-3 text-start text-body text-text-2 pointer-coarse:h-11"
          aria-keyshortcuts="/ Meta+K Control+K"
        >
          {icon}
          <span className="truncate max-md:sr-only">{t('placeholder')}</span>
          <kbd aria-hidden="true" className="ms-auto shrink-0 font-mono text-meta text-text-2 max-md:hidden">
            {t('shortcutHint')}
          </kbd>
        </button>
      }
    >
      <div className="flex flex-col gap-3">
        <Label htmlFor={`${id}-input`} className="sr-only">
          {t('label')}
        </Label>
        <Input
          id={`${id}-input`}
          type="search"
          autoComplete="off"
          placeholder={t('placeholder')}
          value={view.query}
          onChange={(event) => view.onQueryChange(event.target.value)}
          onKeyDown={view.onKeyDown}
        />
        <output aria-live="polite" className="text-meta text-text-2">
          {announcement}
        </output>
        {jobs.length > 0 && (
          <section aria-labelledby={`${id}-jobs`}>
            <h3 id={`${id}-jobs`} className="px-3 pb-1 text-meta font-bold text-text-2">
              {t('groups.jobs')}
            </h3>
            <ul>
              {jobs.map((job) => (
                <li key={job.id}>
                  {/* The hrefs are built from opaque ids, which typed routes cannot check. */}
                  <Link href={job.href as Route} className={result} onClick={view.onChosen}>
                    {job.title}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {candidates.length > 0 && (
          <section aria-labelledby={`${id}-candidates`}>
            <h3 id={`${id}-candidates`} className="px-3 pb-1 text-meta font-bold text-text-2">
              {t('groups.candidates')}
            </h3>
            <ul>
              {candidates.map((person) => (
                <li key={person.personId}>
                  <Link href={person.href as Route} className={result} onClick={view.onChosen}>
                    <span>
                      {t('candidate', { name: person.name, job: person.job })}
                      {person.apart && <ApartLine apart={person.apart} />}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {view.status === 'done' && (evidence.length > 0 || evidenceUnavailable) && (
          <section aria-labelledby={`${id}-evidence`}>
            <h3 id={`${id}-evidence`} className="px-3 pb-1 text-meta font-bold text-text-2">
              {t('groups.evidence')}
            </h3>
            {evidenceUnavailable ? (
              <p className="px-3 text-body text-text-2">{t('evidenceUnavailable')}</p>
            ) : (
              <ul>
                {evidence.map((item) => {
                  const provenance = tAll(`evidence.provenance.${item.provenance}`);
                  // The source line under the excerpt names the source once, so the title is the candidate alone.
                  const marks = evidenceMarks(item, query, 0);
                  return (
                    <li key={item.itemId}>
                      {/* Named by its content, marks' hidden labels included: an aria-label fails axe's label-content-name-mismatch. */}
                      <Link
                        href={item.href as Route}
                        className={`${result} flex-col items-start gap-1`}
                        onClick={view.onChosen}
                      >
                        {item.name && <span>{item.name}</span>}
                        <span className="font-normal text-text-2">
                          {marks.excerpt.length > 0 ? (
                            marked(item.excerpt, marks.excerpt, item.itemId, t('marked'), item.label)
                          ) : (
                            // Nothing marked (a claim, or no match in the excerpt): plain text, its source still named once.
                            <>
                              {item.excerpt}
                              <span className="block font-mono text-meta font-normal text-text-2">{item.label}</span>
                            </>
                          )}
                        </span>
                        {/* A referee's word wears the interviewer's look, as on the profile. */}
                        <ProvenanceTag
                          provenance={item.provenance === 'referee' ? 'interviewer' : item.provenance}
                          label={provenance}
                        />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
      </div>
    </Dialog>
  );
}
