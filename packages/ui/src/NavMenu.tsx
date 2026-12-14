'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button } from './Button.tsx';
import { cx } from './cx.ts';

export type NavMenuProps = {
  /** The visible button label ("Menu"). */
  menuLabel: string;
  /** The navigation landmark's name. */
  navLabel: string;
  /** The links; a click on one closes the menu. */
  children: ReactNode;
  /** Extra classes for the nav from 1024 px up, where it sits inline. */
  className?: string | undefined;
};

const menuIcon = 'M4 7h16M4 12h16M4 17h16';
const closeIcon = 'M6 6l12 12M18 6L6 18';

/**
 * The site header's navigation (AIV-P1-360): a labelled "Menu" button below 1024 px that opens the links under the header
 * row, and the links inline from 1024 px up. Place it as a child of a wrapping flex row: its button takes the end of
 * the row and its nav drops to a full-width row of its own. The opened menu takes focus; Escape closes it and returns
 * focus to the button; the button announces whether it is expanded.
 */
export function NavMenu({ menuLabel, navLabel, children, className }: NavMenuProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    if (open) nav.current?.querySelector('a')?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    // A chosen link or submit closes the menu (a listener, not a JSX handler: the nav is not itself interactive).
    const choose = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest('a, button[type=submit]')) setOpen(false);
    };
    const el = nav.current;
    document.addEventListener('keydown', close);
    el?.addEventListener('click', choose);
    return () => {
      document.removeEventListener('keydown', close);
      el?.removeEventListener('click', choose);
    };
  }, [open]);
  return (
    <>
      <Button
        variant="ghost"
        ref={button}
        className="ms-auto lg:hidden"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} aria-hidden className="size-4.5">
          <path d={open ? closeIcon : menuIcon} />
        </svg>
        {menuLabel}
      </Button>
      <nav
        ref={nav}
        id={id}
        aria-label={navLabel}
        className={cx(
          open ? 'flex' : 'hidden',
          'order-last basis-full flex-col gap-3 pb-2 lg:order-none lg:flex lg:basis-auto lg:flex-row lg:items-center lg:pb-0',
          className,
        )}
      >
        {children}
      </nav>
    </>
  );
}
