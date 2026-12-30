'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Input } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { CONSOLE_TERM_MAX, type ConsoleRequestResult, type ConsoleSearchView } from '../domain/consoleSearch.ts';
import { requestHref } from '../domain/support.ts';

// AIV-P5-063: the search box every admin artboard draws in the console's top bar (AAudit, APrivacy: label "Search
// workspaces, people and requests"). No artboard draws the results. Deviations:
// - no "People" group: the console has no read of candidate accounts (#1382 stays open), so the label, placeholder and
//   refusal say only what is searched;
// - under 768 px the box shows with the opened menu, on its own row;
// - no magnifier inside the field: the shared Input has no adornment.
// The results are a listbox of links: arrows move the real focus between them, Enter follows one, Escape closes.

const option =
  'flex min-h-11 flex-col justify-center rounded-control px-3 py-1.5 text-body text-text hover:bg-surface-subtle ' +
  'focus-visible:bg-surface-subtle';

export function ConsoleSearch({ view, onChoose }: { view: ConsoleSearchView; onChoose: () => void }) {
  const t = useTranslations('ops.search');
  const tType = useTranslations('ops.workspaces.type');
  const tSupport = useTranslations('ops.support');
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const { workspaces, requests, support } = view.results;
  const found = workspaces.length + requests.length + support.length;
  const options = () => [...(box.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
  const input = () => box.current?.querySelector('input');

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      if (!view.open) return;
      event.preventDefault();
      input()?.focus();
      view.onOpenChange(false);
      return;
    }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    // Closed by Escape or a chosen result: an arrow brings the results back.
    if (!view.open) return view.onOpenChange(true);
    const all = options();
    if (all.length === 0) return;
    event.preventDefault();
    // From the field (-1): down goes to the first, up to the last. Up from the first goes back to the field.
    const at = all.indexOf(document.activeElement as HTMLElement);
    const next = at === -1 && step === -1 ? all.length - 1 : at + step;
    if (next < 0) input()?.focus();
    else all[Math.min(next, all.length - 1)]?.focus();
  };

  const message =
    view.status === 'searching'
      ? t('searching')
      : view.status === 'refused'
        ? t('refused')
        : view.status === 'error'
          ? t('error')
          : view.status === 'done'
            ? found > 0
              ? t(view.results.more ? 'foundMore' : 'found', { count: found })
              : t('nothing', { term: view.term.trim() })
            : '';

  const link = (key: string, href: string, main: ReactNode, sub?: ReactNode) => (
    <Link
      key={key}
      // Built from opaque ids or a fixed page, which typed routes cannot check.
      href={href as Route}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a native <option> cannot be a link
      role="option"
      aria-selected={focused === key}
      onFocus={() => setFocused(key)}
      onBlur={() => setFocused(null)}
      className={option}
      onClick={() => {
        view.onOpenChange(false);
        onChoose();
        // The result is hidden now: the page takes the focus, also when the result is the page in view.
        document.getElementById('content')?.focus({ preventScroll: true });
      }}
    >
      <span className="truncate font-bold">{main}</span>
      {sub && <span className="truncate text-meta text-text-2">{sub}</span>}
    </Link>
  );
  const request = (r: ConsoleRequestResult) =>
    r.kind === 'privacy'
      ? link(r.id, '/ops/privacy', t('privacy', { ending: r.ending }), r.workspaceName)
      : link(r.id, '/ops/moderation', t('listing', { title: r.title }), r.workspaceName);
  const group = (name: 'workspaces' | 'requests' | 'support', items: ReactNode[]) =>
    items.length > 0 && (
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- ARIA's group inside a listbox; no native tag
      <div role="group" aria-labelledby={`${id}-${name}`}>
        <p id={`${id}-${name}`} role="presentation" className="px-3 py-1 text-meta font-bold text-text-2">
          {t(`groups.${name}`)}
        </p>
        {items}
      </div>
    );

  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- arrow and Escape keys bubble up from the field and the results
    <div
      ref={box}
      className="relative w-full"
      onKeyDown={onKeyDown}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) view.onOpenChange(false);
      }}
      onFocus={() => view.onOpenChange(true)}
    >
      <label htmlFor={`${id}-input`} className="sr-only">
        {t('label')}
      </label>
      <Input
        id={`${id}-input`}
        type="search"
        autoComplete="off"
        maxLength={CONSOLE_TERM_MAX}
        placeholder={t('placeholder')}
        aria-controls={view.open && found > 0 ? `${id}-results` : undefined}
        value={view.term}
        onChange={(event) => view.onTermChange(event.target.value)}
      />
      <div
        className={
          view.open
            ? 'absolute inset-x-0 top-full z-40 mt-1 max-h-[70vh] min-w-64 overflow-y-auto rounded-control border border-border bg-surface-raised p-1 shadow-pop'
            : 'sr-only'
        }
      >
        {/* In the page from the start, so a change in it is announced. Not `role="status"`: this bar is on every
            console page, and an empty status there stands beside the page's own. */}
        <div aria-live="polite" aria-atomic="true">
          {view.open && message && <p className="px-3 py-1 text-meta text-text-2">{message}</p>}
        </div>
        {view.open && found > 0 && (
          // A press keeps the focus where it is: Safari gives a clicked link none, and the panel would close first.
          <div
            id={`${id}-results`}
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a native <select> cannot hold grouped links
            role="listbox"
            tabIndex={-1}
            aria-label={t('results')}
            onMouseDown={(event) => event.preventDefault()}
          >
            {group(
              'workspaces',
              workspaces.map((w) =>
                link(w.id, `/ops/workspaces/${w.id}`, t('workspace', { name: w.name, type: tType(w.type) })),
              ),
            )}
            {group(
              'support',
              support.map((r) =>
                link(
                  r.id,
                  requestHref(r.id),
                  t('support', { number: r.number, title: r.title ?? tSupport('removed') }),
                  [
                    r.candidate ? tSupport('candidate', { ending: r.candidate }) : r.workspaceName,
                    tSupport(`statuses.${r.status}`),
                  ]
                    .filter(Boolean)
                    .join(' · '),
                ),
              ),
            )}
            {group('requests', requests.map(request))}
          </div>
        )}
      </div>
    </div>
  );
}
