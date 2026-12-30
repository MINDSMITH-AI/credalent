import type { ComponentProps, ReactNode } from 'react';
import { cx } from './cx.ts';

export type NoteTone = 'ok' | 'warn' | 'err' | 'ai';

// The rest reaches the box, for a note that is a live region or takes focus (role, tabIndex, ref).
type Base = Omit<ComponentProps<'p'>, 'children'> & {
  as?: 'p' | 'output';
  children?: ReactNode;
  /** A button or link at the end of the note, under its words where they would get too narrow to read. */
  action?: ReactNode;
};
// Status colour always travels with an icon and a word (DESIGN.md): a toned note needs its bold lead word.
export type NoteProps = Base & ({ tone?: undefined; lead?: string } | { tone: NoteTone; lead: string });

const noteTones: Record<NoteTone | 'info', string> = {
  info: 'border-border bg-surface-subtle text-text-2',
  ok: 'border-ok-border bg-ok-bg text-ok-text',
  warn: 'border-warn-border bg-warn-bg text-warn-text',
  err: 'border-err-border bg-err-bg text-err-text',
  ai: 'border-ai-border bg-ai-bg text-ai-text',
};

// 16 px stroke icons, one per tone, so the tone is never colour alone.
const paths: Record<NoteTone | 'info', string> = {
  info: 'M8 7v4M8 4.8v.2M8 14a6 6 0 1 0 0-12 6 6 0 0 0 0 12Z',
  ok: 'm4.5 8.5 2.5 2.5 4.5-5M8 14a6 6 0 1 0 0-12 6 6 0 0 0 0 12Z',
  warn: 'M8 6v3.5M8 11.6v.2M7 2.5 1.5 12a1.2 1.2 0 0 0 1 1.8h11a1.2 1.2 0 0 0 1-1.8L9 2.5a1.2 1.2 0 0 0-2 0Z',
  err: 'm5.5 5.5 5 5m0-5-5 5M8 14a6 6 0 1 0 0-12 6 6 0 0 0 0 12Z',
  ai: 'M8 2l1.3 3.7L13 7l-3.7 1.3L8 12 6.7 8.3 3 7l3.7-1.3L8 2Z',
};

export function NoteIcon({ tone }: { tone: NoteTone | 'info' }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="mt-0.5 size-4.5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[tone]} />
    </svg>
  );
}

/** Credalent Blue `.cr-note`: one or two sentences beside what they explain. `ai` is only for the assistant's own suggestion. */
export function Note({ tone, lead, children, className, action, as = 'p', ...box }: NoteProps) {
  // Both tags take the same attributes here; the cast spares a union of element prop types.
  const Box = as as 'p';
  const t = tone ?? 'info';
  const words = (
    <span className={action ? 'min-w-0 flex-1 basis-64 break-words' : undefined}>
      {lead && <b className="font-bold">{children ? `${lead} ` : lead}</b>}
      {children}
    </span>
  );
  return (
    <Box
      {...box}
      className={cx(
        'flex items-start gap-3 rounded-control border px-4 py-3 text-label font-normal',
        noteTones[t],
        className,
      )}
    >
      <NoteIcon tone={t} />
      {action ? (
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
          {words}
          {action}
        </span>
      ) : (
        words
      )}
    </Box>
  );
}
