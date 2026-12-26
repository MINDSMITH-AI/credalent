import type { ReactNode } from 'react';
import { Avatar } from './Avatar.tsx';

export type MessageBubbleProps = {
  /** This side's own message: at the end, in the action colour, without an avatar. */
  mine: boolean;
  /** The writer, for the avatar; blank when no name is known. */
  name: string;
  /** Who and when, from i18n. */
  meta: ReactNode;
  /** What can be done with this message, beside its meta line. */
  actions?: ReactNode;
  children: ReactNode;
};

/** One message of a conversation, as a list item: the caller owns the `<ol>` and its name. Line breaks are kept. */
export function MessageBubble({ mine, name, meta, actions, children }: MessageBubbleProps) {
  return (
    <li className={mine ? 'flex flex-col items-end' : 'flex items-end gap-2.5'}>
      {!mine && <Avatar name={name} />}
      <div className={`flex max-w-4/5 flex-col gap-1 ${mine ? 'items-end' : 'items-start'}`}>
        <p
          className={`rounded-card px-4 py-3 text-body wrap-anywhere whitespace-pre-wrap ${
            mine ? 'bg-action text-on-action' : 'bg-surface-subtle text-text'
          }`}
        >
          {children}
        </p>
        <div className="flex flex-wrap items-center gap-2 text-meta text-text-2">
          <span>{meta}</span>
          {actions}
        </div>
      </div>
    </li>
  );
}
