import type { ReactNode } from 'react';
import { cx } from './cx.ts';

export type AgentSuggestion = { id: string; label: string };

export type AgentProps = {
  /** "Ask about this page", from i18n. */
  prompt: ReactNode;
  /** Up to two questions in the person's words (more are not shown); the page answers or opens a preview (PreviewBanner / PreviewConfirmCard). */
  suggestions: readonly AgentSuggestion[];
  onSelect: (id: string) => void;
  /** What the person's own agent can do from this screen, in plain words from i18n. Never a tool id (owner, 13 Dec 2026). */
  actions?: readonly string[];
  /** "Nothing changes until you confirm." Shown whenever a suggestion can change something. */
  confirmNote?: string;
  className?: string;
};

/**
 * The AgentBar (credalent-blue AgentBar, `.cr-agent`): the assistant strip under a page head, all in the violet ai tokens (the assistant only).
 * It never applies anything: a suggestion that changes data goes through the shared PreviewConfirm (AGENTS.md 1.5).
 */
// Deviation from the AgentBar: its prompts are 44 px targets, not 32 px pills (AGENTS.md section 4 touch targets).
export function Agent({ prompt, suggestions, onSelect, actions, confirmNote, className }: AgentProps) {
  return (
    <div
      className={cx(
        'flex flex-wrap items-center gap-3 rounded-card border border-ai-border bg-ai-bg px-4 py-3 text-ai-text',
        className,
      )}
    >
      <p className="min-w-0 flex-1 basis-50 text-label font-bold">
        {prompt}
        {confirmNote && <span className="block text-meta font-normal">{confirmNote}</span>}
      </p>
      {suggestions.slice(0, 2).map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => onSelect(s.id)}
          className="inline-flex min-h-11 items-center rounded-full border border-ai-border bg-surface px-3 py-1 text-meta font-bold text-ai-text"
        >
          {s.label}
        </button>
      ))}
      {actions && (
        <ul className="flex flex-wrap gap-x-3 text-meta">
          {actions.map((action) => (
            <li key={action}>{action}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
