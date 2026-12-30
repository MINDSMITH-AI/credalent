'use client';

import * as ToastPrimitive from '@radix-ui/react-toast';
import type { ReactElement, ReactNode } from 'react';
import { Button } from './Button.tsx';
import { CloseIcon } from './CloseIcon.tsx';
import { NoteIcon, type NoteTone } from './Note.tsx';
import { Tile } from './Tile.tsx';

export type ToastProviderProps = {
  /** Announced with each toast, e.g. "Notification", from i18n. */
  toastLabel: string;
  /** Name of the toast region, e.g. "Notifications (F8)", from i18n. */
  regionLabel: string;
  children: ReactNode;
};

/** Mount once near the root; toasts render into its viewport at the start-bottom corner (owner, 30 Dec 2026):
 * beside the signed-in sidebar, above a page's bottom bar (both in styles.css), and on a phone above the assistant's icon.
 * A toast is as wide as its words need, up to 36rem; the empty part beside a short one lets clicks through. */
export function ToastProvider({ toastLabel, regionLabel, children }: ToastProviderProps) {
  return (
    <ToastPrimitive.Provider label={toastLabel} swipeDirection="left">
      {children}
      <ToastPrimitive.Viewport
        label={regionLabel}
        data-toasts
        className="fixed start-0 bottom-0 pointer-events-none z-50 flex w-full max-w-xl flex-col gap-2 p-4 max-sm:bottom-16"
      />
    </ToastPrimitive.Provider>
  );
}

type Base = {
  title: ReactNode;
  description?: ReactNode;
  /** Accessible name of the close button, from i18n. */
  closeLabel: string;
  /** One button or link; using it closes the toast. `altText` tells a screen reader user another way to do it. */
  action?: { altText: string; children: ReactElement };
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Milliseconds before it closes itself; Radix pauses the timer on hover and focus. */
  duration?: number;
  /** `background` for news the person did not ask for: announced politely, never over what is being read. */
  type?: 'foreground' | 'background';
};
// Status colour always travels with an icon and a word (DESIGN.md): a status toast needs its lead word, as a Note does.
export type ToastProps = Base &
  (
    | { tone?: undefined; lead?: undefined }
    | { tone: 'info'; lead?: string }
    | { tone: Exclude<NoteTone, 'ai'>; lead: string }
  );

// shortcut: no RTL swipe direction yet; add it when Arabic ships (epic #33)
export function Toast({ title, description, closeLabel, action, tone, lead, ...root }: ToastProps) {
  return (
    <ToastPrimitive.Root
      className="pointer-events-auto flex items-start gap-3 rounded-card border border-border bg-surface-raised p-4 text-text sm:w-fit sm:min-w-96 shadow-pop transition-opacity duration-motion ease-case starting:opacity-0 motion-reduce:transition-none"
      {...root}
    >
      {tone && (
        <Tile tone={tone === 'info' ? 'brand' : tone}>
          <NoteIcon tone={tone} />
        </Tile>
      )}
      {/* The action sits beside the words, and under them where they would get too narrow to read. */}
      <div className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-40 break-words">
          {lead && <b className="block text-meta font-bold text-text-2">{lead}</b>}
          <ToastPrimitive.Title className="text-body font-bold">{title}</ToastPrimitive.Title>
          {description && (
            <ToastPrimitive.Description className="mt-1 text-meta text-text-2">
              {description}
            </ToastPrimitive.Description>
          )}
        </div>
        {action && (
          <ToastPrimitive.Action asChild altText={action.altText}>
            {action.children}
          </ToastPrimitive.Action>
        )}
      </div>
      <ToastPrimitive.Close asChild>
        <Button variant="ghost" size="iconOnly" aria-label={closeLabel} className="shrink-0">
          <CloseIcon />
        </Button>
      </ToastPrimitive.Close>
    </ToastPrimitive.Root>
  );
}
