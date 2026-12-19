'use client';

import { createContext, useContext, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CloseIcon } from './CloseIcon.tsx';
import { cx } from './cx.ts';
import { IconButton } from './IconButton.tsx';
import { SparkleIcon } from './ViewIcons.tsx';

export type AgentSuggestion = { id: string; label: string };

/** One person's choice to hide the strip, for every page; the app keeps it (a flag, no personal data). */
export type AgentPreference = {
  hidden: boolean;
  onChange: (hidden: boolean) => void;
  /** The X's name, "Hide Ask Credalent". */
  hideLabel: string;
  /** The button that brings it back, "Ask Credalent". */
  showLabel: string;
  /** Read with that button: where it went. */
  hiddenHint: string;
  /** Leads the line of what an agent can also do, "Your agent can also:". */
  alsoLabel: string;
};

const subscribeNothing = () => () => {};

const Preference = createContext<AgentPreference | null>(null);
/** Without it the strip has no close button. */
export const AgentPreferenceProvider = Preference.Provider;

export type AgentProps = {
  /** "Ask about this page", from i18n. */
  prompt: ReactNode;
  /** Up to two questions or actions in the person's words (more are not shown); each does something. */
  suggestions: readonly AgentSuggestion[];
  onSelect: (id: string) => void;
  /** What the person's own agent can do from this screen: words to read, never buttons (AIV-P1-530). */
  actions?: readonly string[];
  /** "Nothing changes until you confirm." Shown whenever a suggestion can change something. */
  confirmNote?: string;
  className?: string;
};

/**
 * The AgentBar (credalent-blue AgentBar, `.cr-agent`): the assistant strip under a page head, all in the violet ai tokens (the assistant only).
 * It never applies anything: a suggestion that changes data goes through the shared PreviewConfirm (AGENTS.md 1.5).
 * Hidden, it leaves a button in the page header's `data-agent-reopen` slot (in place on a page with no header).
 */
// Deviations from the AgentBar (owner, 18 Dec 2026): a smaller strip (py-2, a 28 px icon, 12 px prompt) and an icon-only reopen button.
// Deviation from the AgentBar: its prompts are 44 px targets, not 32 px pills (AGENTS.md section 4 touch targets).
export function Agent({ prompt, suggestions, onSelect, actions, confirmNote, className }: AgentProps) {
  const preference = useContext(Preference);
  const hidden = preference?.hidden ?? false;
  // The control that takes focus after the X or the reopen button is used.
  const focusNext = useRef(false);
  const focus = (element: HTMLElement | null) => {
    if (element && focusNext.current) {
      focusNext.current = false;
      element.focus();
    }
  };
  // undefined: on the server; null: this page has no header slot. React reads it again after the commit, so the header
  // drawn with the strip is found.
  const slot = useSyncExternalStore(
    subscribeNothing,
    () => document.querySelector('[data-agent-reopen]'),
    () => undefined,
  );
  const toggle = (next: boolean) => {
    focusNext.current = true;
    preference?.onChange(next);
  };

  if (preference && hidden) {
    if (slot === undefined) return null;
    const reopen = (
      <IconButton
        ref={focus}
        className={cx('border-ai-border text-ai-text', !slot && 'self-end')}
        aria-description={preference.hiddenHint}
        label={preference.showLabel}
        icon={<SparkleIcon />}
        onClick={() => toggle(false)}
      />
    );
    return slot ? createPortal(reopen, slot) : reopen;
  }
  return (
    <div
      className={cx(
        'relative flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card border border-ai-border bg-ai-bg py-2 ps-3 pe-2 text-ai-text',
        preference !== null && 'max-md:pe-13',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="grid size-7 shrink-0 place-items-center rounded-control border border-ai-border bg-surface"
      >
        <SparkleIcon className="size-4" />
      </span>
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-meta font-bold">{prompt}</p>
        {(confirmNote || actions) && (
          <div className="text-meta">
            {confirmNote && <span className="me-1">{confirmNote}</span>}
            {actions && (
              <>
                {preference && <span className="me-1">{preference.alsoLabel}</span>}
                <ul className="inline">
                  {actions.map((action, index) => (
                    <li key={action} className="inline">
                      {index > 0 && <span aria-hidden="true">{' · '}</span>}
                      {action}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </div>
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {suggestions.slice(0, 2).map((s, index) => (
            <button
              key={s.id}
              ref={index === 0 ? focus : undefined}
              type="button"
              onClick={() => onSelect(s.id)}
              className="inline-flex min-h-11 items-center rounded-full border border-ai-border bg-surface px-4 text-meta leading-tight font-bold text-ai-text"
            >
              {s.label}
            </button>
          ))}
        </div>
      )}
      {preference && (
        <span className="max-md:absolute max-md:end-2 max-md:top-2">
          <IconButton
            ref={suggestions.length === 0 ? focus : undefined}
            variant="ghost"
            className="text-ai-text"
            label={preference.hideLabel}
            icon={<CloseIcon />}
            onClick={() => toggle(true)}
          />
        </span>
      )}
    </div>
  );
}
