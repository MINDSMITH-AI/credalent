import { Bell } from 'lucide-react';
import Link from 'next/link';
import { notificationsHref } from '../domain/links.ts';

/**
 * The signed-in header's bell (AIV-P2-193). Drawn by the layout on the server and passed to the shell, as the theme
 * switch is, so a visitor who is not signed in downloads nothing for it (the script budget in lighthouserc.cjs).
 * shortcut: no `aria-current` on the notifications page, as the layout does not know the path; draw it in the shell once
 * that budget has room.
 */
export function NotificationsBell({ word, label, count }: { word: string; label: string; count: number | null }) {
  return (
    <Link
      href={notificationsHref}
      aria-label={label}
      className="relative inline-flex min-h-11 min-w-11 items-center justify-center gap-2 self-start rounded-control text-text hover:bg-surface-subtle lg:self-auto"
    >
      <Bell aria-hidden size={20} />
      {/* In the phone menu the bell has its word, as the other entries do. */}
      <span className="text-label lg:hidden">{word}</span>
      {!!count && (
        <span
          aria-hidden
          className="min-w-4.5 rounded-full bg-err-text px-1 text-center text-meta leading-4.5 font-bold text-surface lg:absolute lg:end-0.5 lg:top-0.5"
        >
          {count}
        </span>
      )}
    </Link>
  );
}
