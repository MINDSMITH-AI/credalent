'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useRef, type ComponentProps, type FocusEvent, type ReactNode } from 'react';
import { Button } from './Button.tsx';
import { ButtonRow, type ButtonSlots } from './ButtonRow.tsx';
import { CloseIcon } from './CloseIcon.tsx';
import { cx } from './cx.ts';
import { onePress } from './onePress.ts';

type ContentProps = ComponentProps<typeof DialogPrimitive.Content>;

export type DialogProps = {
  title: ReactNode;
  description?: ReactNode;
  /** Accessible name of the close button, from i18n. */
  closeLabel: string;
  /** Disables the close button, e.g. while a confirmed change is being applied. */
  closeDisabled?: boolean;
  /** The element that opens the dialog, usually a Button. */
  trigger?: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Move initial focus (preventDefault, then focus an element); never onto a destructive button. */
  onOpenAutoFocus?: ContentProps['onOpenAutoFocus'];
  /** Return focus elsewhere than to what opened the dialog (preventDefault, then focus an element). */
  onCloseAutoFocus?: ContentProps['onCloseAutoFocus'];
  onEscapeKeyDown?: ContentProps['onEscapeKeyDown'];
  /** A full-height panel at the inline end, for a record opened from the page, instead of a centred dialog. */
  side?: boolean;
  /** For a list that runs from edge to edge: no padding around the content, and the title lines up with its rows (`px-5`). */
  flush?: boolean;
  /** Only for a preview of a whole page, which needs its width; at `sm:` so it wins over the one shared width. */
  className?: string;
  children?: ReactNode;
};

/** Wrap a footer Button in DialogClose to close the dialog without controlling `open`. */
export const DialogClose = DialogPrimitive.Close;

/**
 * The dialog's action row, last in its content or form; pinned to the bottom while the content scrolls. The buttons are
 * named, not listed, so they are always Cancel, secondary, main (ButtonRow). Children are what stands above them, such
 * as a refused save's message, so it is seen wherever the content is scrolled to. On a window under 40rem high (200%
 * zoom) it scrolls with the content, which it would otherwise cover.
 */
export function DialogFooter({ children, ...buttons }: ButtonSlots & { children?: ReactNode }) {
  return (
    <div
      data-dialog-footer
      className="bottom-0 z-10 -mx-8 flex flex-col gap-2 border-t border-border bg-surface-raised px-8 py-4 [@media(min-height:40rem)]:sticky"
    >
      {children}
      <ButtonRow {...buttons} />
    </div>
  );
}

const FOCUS_RING = 4;

/**
 * Scrolls a field reached by keyboard out from under the pinned title and footer (WCAG 2.4.11). Browsers count a field
 * under a sticky row as in view, and scroll padding would move the content whenever a pinned button takes focus.
 */
function clearPinnedRows({ currentTarget: panel, target }: FocusEvent<HTMLElement>) {
  const footer = panel.querySelector('[data-dialog-footer]');
  // Not a checkbox or button pressed by mouse (below): moving it between press and release would lose the click.
  if (!panel.querySelector('[data-dialog-body]')?.contains(target) || footer?.contains(target)) return;
  if (!target.matches(':focus-visible')) return;
  const under = footer ? target.getBoundingClientRect().bottom + FOCUS_RING - footer.getBoundingClientRect().top : 0;
  if (under > 0) panel.scrollTop += Math.ceil(under);
  const title = panel.firstElementChild?.getBoundingClientRect().bottom ?? 0;
  const over = title + FOCUS_RING - target.getBoundingClientRect().top;
  if (over > 0) panel.scrollTop -= Math.ceil(over);
}

// Radix traps focus, restores it to the trigger, closes on Escape, labels the dialog by its title and stops the page
// behind from scrolling. A pass-through frame inset 16 px from the viewport centres the panel (under 640 px it is a bottom sheet: full width, pinned to the bottom, top corners rounded, the frame still 16 px below the top so a tall sheet scrolls); max-h-full caps it to the
// frame, so tall content scrolls inside the panel at 390 px and at 200% zoom. The title, the close button and a
// DialogFooter are sticky inside that one scroller, so the arrow keys scroll it from any of them.
export function Dialog({
  title,
  description,
  closeLabel,
  closeDisabled,
  trigger,
  onOpenAutoFocus,
  onCloseAutoFocus,
  onEscapeKeyDown,
  side = false,
  flush = false,
  className,
  children,
  ...root
}: DialogProps) {
  // Radix returns focus to its Trigger only; a dialog opened from state goes back to what had focus before it.
  // An `autoFocus` child takes focus before this reads it: use onOpenAutoFocus instead, or focus is not returned.
  const opener = useRef<Element | null>(null);
  return (
    <DialogPrimitive.Root {...root}>
      {trigger && <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger>}
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-panel/40 transition-opacity duration-motion ease-case starting:opacity-0 motion-reduce:transition-none" />
        <div
          className={cx(
            'pointer-events-none fixed z-50 flex',
            side
              ? 'inset-0 justify-end'
              : 'inset-4 items-center justify-center max-sm:inset-x-0 max-sm:bottom-0 max-sm:items-end',
          )}
        >
          <DialogPrimitive.Content
            className={cx(
              'pointer-events-auto relative flex max-h-full w-full flex-col overflow-y-auto border-border bg-surface-raised shadow-pop',
              side
                ? 'max-w-md border-s'
                : 'max-w-180 rounded-dialog border max-sm:max-w-none max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0',
              !flush && 'pb-8 has-data-dialog-footer:pb-0',
              'transition-opacity duration-motion ease-case starting:opacity-0 motion-reduce:transition-none',
              className,
            )}
            {...(description ? {} : { 'aria-describedby': undefined })}
            onOpenAutoFocus={(event) => {
              opener.current = document.activeElement;
              onOpenAutoFocus?.(event);
            }}
            onCloseAutoFocus={(event) => {
              onCloseAutoFocus?.(event);
              // Unless the screen has already moved focus itself.
              if (trigger || event.defaultPrevented || document.activeElement !== document.body) return;
              event.preventDefault();
              if (opener.current instanceof HTMLElement) opener.current.focus();
            }}
            {...(onEscapeKeyDown ? { onEscapeKeyDown } : {})}
            onFocus={clearPinnedRows}
          >
            <DialogPrimitive.Title
              className={cx(
                'sticky top-0 z-10 bg-surface-raised pe-16 font-display text-section text-text',
                flush ? 'ps-5 pt-4 pb-3' : 'ps-8 pt-8 pb-2',
              )}
            >
              {title}
            </DialogPrimitive.Title>
            {description && (
              <DialogPrimitive.Description className="px-8 text-body text-text-2">
                {description}
              </DialogPrimitive.Description>
            )}
            {children && (
              <div data-dialog-body className={flush ? undefined : cx('px-8', description ? 'pt-4' : 'pt-2')}>
                {children}
              </div>
            )}
            {/* Last in the DOM, so initial focus goes to the content; drawn first, over the title. */}
            <div className="sticky top-0 z-20 order-first">
              {/* It can sit where the opening button was, so the opening gesture never closes (AIV-P1-768). */}
              <DialogPrimitive.Close asChild {...onePress()}>
                <Button
                  variant="ghost"
                  size="iconOnly"
                  aria-label={closeLabel}
                  disabled={closeDisabled}
                  className="absolute end-2 top-2"
                >
                  <CloseIcon />
                </Button>
              </DialogPrimitive.Close>
            </div>
          </DialogPrimitive.Content>
        </div>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
