'use client';

import * as ToastPrimitive from '@radix-ui/react-toast';
import type { ReactElement, ReactNode } from 'react';
import { Button } from './Button.tsx';
import { CloseIcon } from './CloseIcon.tsx';
import { cx } from './cx.ts';
import { NoteIcon, noteTones, type NoteTone } from './Note.tsx';

export type ToastProviderProps = {
  /** Announced with each toast, e.g. "Notification", from i18n. */
  toastLabel: string;
  /** Name of the toast region, e.g. "Notifications (F8)", from i18n. */
  regionLabel: string;
  children: ReactNode;
};

/** Mount once near the root; toasts render into its viewport at the end-bottom corner. */
export function ToastProvider({ toastLabel, regionLabel, children }: ToastProviderProps) {
  return (
    <ToastPrimitive.Provider label={toastLabel}>
      {children}
      <ToastPrimitive.Viewport
        label={regionLabel}
        className="fixed end-0 bottom-0 z-50 flex w-full max-w-sm flex-col gap-2 p-4"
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
      className={cx(
        'relative flex items-start gap-3 rounded-card border p-4 pe-12 shadow-pop transition-opacity duration-motion ease-case starting:opacity-0 motion-reduce:transition-none',
        tone ? noteTones[tone] : 'border-border bg-surface-raised text-text',
      )}
      {...root}
    >
      {tone && <NoteIcon tone={tone} />}
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        {lead && <b className="text-meta font-bold">{lead}</b>}
        <ToastPrimitive.Title className="text-body font-bold">{title}</ToastPrimitive.Title>
        {description && (
          <ToastPrimitive.Description className={cx('text-meta', !tone && 'text-text-2')}>
            {description}
          </ToastPrimitive.Description>
        )}
        {action && (
          <ToastPrimitive.Action asChild altText={action.altText} className="mt-2">
            {action.children}
          </ToastPrimitive.Action>
        )}
      </div>
      <ToastPrimitive.Close asChild>
        <Button variant="ghost" size="iconOnly" aria-label={closeLabel} className="absolute end-2 top-2">
          <CloseIcon />
        </Button>
      </ToastPrimitive.Close>
    </ToastPrimitive.Root>
  );
}
