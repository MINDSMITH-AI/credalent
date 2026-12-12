import type { ReactNode } from 'react';
import { cx } from './cx.ts';

export type AgentSuggestion = { id: string; label: string };

export type AgentProps = {
  /** "Ask about this page", from i18n. */
  prompt: ReactNode;
  /** One or two questions in the person's words; the page answers or opens a preview (PreviewBanner / PreviewConfirmCard). */
  suggestions: readonly AgentSuggestion[];
  onSelect: (id: string) => void;
  /** The tool (or tools) an agent would call for the same thing, each shown in mono. */
  tool?: string | readonly string[];
  /** "Nothing changes until you confirm." Shown whenever a suggestion can change something. */
  confirmNote?: string;
  className?: string;
};

/**
 * Credalent Blue `.cr-agent`: the assistant strip under a page head, all in the violet ai tokens (the assistant only).
 * It never applies anything: a suggestion that changes data goes through the shared PreviewConfirm (AGENTS.md 1.5).
 */
export function Agent({ prompt, suggestions, onSelect, tool, confirmNote, className }: AgentProps) {
  return (
    <div
      className={cx(
        'flex flex-wrap items-center gap-3 rounded-card border border-ai-border bg-ai-bg px-4 py-3 text-ai-text',
        className,
      )}
    >
      <p className="min-w-50 flex-1 text-label font-bold">
        {prompt}
        {confirmNote && <span className="block text-meta font-normal">{confirmNote}</span>}
      </p>
      {suggestions.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => onSelect(s.id)}
          className="inline-flex min-h-11 items-center rounded-full border border-ai-border bg-surface px-3 py-1 text-meta font-bold text-ai-text"
        >
          {s.label}
        </button>
      ))}
      {([] as readonly string[]).concat(tool ?? []).map((name) => (
        <code
          key={name}
          className="inline-flex items-center rounded-tag border border-border bg-surface px-2 py-0.5 font-mono text-chip font-normal text-text-2"
        >
          {name}
        </code>
      ))}
    </div>
  );
}
