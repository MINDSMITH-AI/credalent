import { useEffect, useId, useRef, useState } from 'react';

/**
 * The account menu's state: opens from the button, takes focus into its first item, and closes on Escape (focus back
 * on the button), on a click outside, and when focus leaves it.
 */
export function useAccountMenuController() {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) root.current?.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"] a`)?.focus();
  }, [open, id]);
  useEffect(() => {
    if (!open) return;
    const panel = root.current;
    const close = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation(); // Escape closes only the innermost menu.
      setOpen(false);
      button.current?.focus();
    };
    const outside = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    panel?.addEventListener('keydown', close);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      panel?.removeEventListener('keydown', close);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [open]);
  return { open, id, root, button, toggle: () => setOpen((o) => !o), close: () => setOpen(false) };
}
