import type { ReactNode } from 'react';
import { Button, buttonClassName } from './Button.tsx';
import { Tile, type TileTone } from './Tile.tsx';

export type Task = {
  id: string;
  /** An 18 px icon for the tile (aria-hidden); the title carries the meaning. */
  icon: ReactNode;
  /** `err` only when something is broken (a bounced email, a failed import), never for "overdue". */
  tone?: TileTone;
  /** Starts with a verb: "Review Round 1 decision", from i18n. */
  title: string;
  /** One line of context: "Karim Nasser · VP of Product". */
  context: ReactNode;
  /** The one action: "Review", "Open list". */
  actionLabel: string;
  /** A link styled as the button, or a button when `onAction` is given instead. */
  href?: string;
  onAction?: () => void;
};

export type TaskRowProps = Task & {
  /** Only the queue's first row is primary; TaskList sets it. */
  primary?: boolean;
};

/**
 * credalent-blue TaskRow: icon tile, verb-first title, one context line and one button. The row is not a link (the
 * button is), and it is at least 44 px tall.
 */
export function TaskRow({ icon, tone, title, context, actionLabel, href, onAction, primary = false }: TaskRowProps) {
  const variant = primary ? 'primary' : 'secondary';
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-4 border-t border-border px-6 py-4 text-label sm:flex-nowrap">
      <Tile {...(tone ? { tone } : {})}>{icon}</Tile>
      <div className="min-w-0 flex-1">
        <h3 className="text-card text-text">{title}</h3>
        <p className="text-meta text-text-3">{context}</p>
      </div>
      {href !== undefined ? (
        <a href={href} className={buttonClassName(variant)}>
          {actionLabel}
        </a>
      ) : (
        <Button variant={variant} onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
}

export type TaskListProps = {
  /** Ordered by what unblocks a hiring decision soonest; the first five are shown. */
  tasks: readonly Task[];
  /** "All 22 tasks", shown when there are more than five; links to the full list. */
  moreLink?: ReactNode;
};

/** The queue the recruiter desk opens on: only the first row's button is primary, at most five rows. */
export function TaskList({ tasks, moreLink }: TaskListProps) {
  return (
    <div>
      {tasks.slice(0, 5).map((task, i) => (
        <TaskRow key={task.id} {...task} primary={i === 0} />
      ))}
      {tasks.length > 5 && moreLink && <div className="border-t border-border px-6 py-3">{moreLink}</div>}
    </div>
  );
}
