import type { ReactNode } from 'react';
import { cx } from './cx.ts';

export type AgentSuggestion = { id: string; label: string };

export type AgentProps = {
  /** "Ask about this page", from i18n. */
  prompt: ReactNode;
  /** Up to two questions in the person's words (more are not shown); the page answers or opens a preview (PreviewBanner / PreviewConfirmCard). */
  suggestions: readonly AgentSuggestion[];
  onSelect: (id: string) => void;
  /** The real MCP tool name (or names) that do this screen's primary actions, each in mono; none yet shows prompts only. */
  tool?: string | readonly string[];
  /** "Nothing changes until you confirm." Shown whenever a suggestion can change something. */
  confirmNote?: string;
  className?: string;
};

/**
 * The AgentBar (credalent-blue AgentBar, `.cr-agent`): the assistant strip under a page head, all in the violet ai tokens (the assistant only).
 * It never applies anything: a suggestion that changes data goes through the shared PreviewConfirm (AGENTS.md 1.5).
 */
// Deviation from the AgentBar: its prompts are 44 px targets, not 32 px pills (AGENTS.md section 4 touch targets).
export function Agent({ prompt, suggestions, onSelect, tool, confirmNote, className }: AgentProps) {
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
