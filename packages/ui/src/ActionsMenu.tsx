'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button } from './Button.tsx';
import { cx } from './cx.ts';

export type ActionsMenuProps = {
  /** The visible button label ("Actions"), from i18n. */
  label: string;
  /** The one primary action, always visible. */
  primary?: ReactNode;
  /** The other actions: inline from 768 px up, behind the button below it. Links and buttons work as they do inline. */
  children: ReactNode;
  className?: string | undefined;
};

/**
 * A header's actions on a phone (AIV-P1-358): one primary stays visible and the rest sit behind an "Actions" button that
 * opens them in a column. From 768 px up the same elements sit inline in a row, so desktop is unchanged. The actions
 * are rendered once, so a dialog trigger inside keeps its own state and focus return. Escape inside it, or a press
 * outside it, closes the opened menu (Escape returns focus to the button); choosing a link closes it, a button that
 * opens a dialog leaves it open behind the dialog.
 */
export function ActionsMenu({ label, primary, children, className }: ActionsMenuProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const el = panel.current;
    el?.querySelector<HTMLElement>('a[href], button:not(:disabled)')?.focus();
    const root = wrapper.current;
    // On the wrapper, not the document: a dialog opened from an action sits in a portal outside it, so its own Escape
    // never reaches this menu.
    const close = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    // A press inside a dialog an action opened is not "away": the menu stays open behind it, so focus can return.
    const away = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      if (!root?.contains(target) && !target.closest?.('dialog, [role=dialog]')) setOpen(false);
    };
    const choose = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest('a')) setOpen(false);
    };
    root?.addEventListener('keydown', close);
    document.addEventListener('pointerdown', away);
    el?.addEventListener('click', choose);
    return () => {
      root?.removeEventListener('keydown', close);
      document.removeEventListener('pointerdown', away);
      el?.removeEventListener('click', choose);
    };
  }, [open]);
  return (
    <div ref={wrapper} className={cx('flex flex-wrap items-center gap-2 md:justify-end', className)}>
      {primary}
      <Button
        variant="secondary"
        ref={button}
        className="md:hidden"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
      >
        {label}
      </Button>
      <div
        ref={panel}
        id={id}
        className={cx(
          open ? 'flex' : 'hidden',
          'basis-full flex-col items-stretch gap-2 md:flex md:basis-auto md:flex-row md:items-center',
        )}
      >
        {children}
      </div>
    </div>
  );
}
