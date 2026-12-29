import { useEffect, useRef, useState } from 'react';

/**
 * A refused form goes to its first invalid control in reading order (DESIGN.md Forms), or a group with no control of its
 * own to mark (data-invalid). `focusInvalid` acts after the next render, when the errors are on the page.
 */
export function useFocusInvalid() {
  const formRef = useRef<HTMLFormElement>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (tick === 0) return;
    const found = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid]');
    // A radio group cannot take focus: its chosen radio does.
    const field = (found?.matches('fieldset') && found.querySelector<HTMLElement>('input:checked')) || found;
    field?.focus({ preventScroll: true });
    // Centred, so the field and the message under it are clear of the page header and the bottom bar.
    field?.scrollIntoView?.({ block: 'center' });
  }, [tick]);
  return { formRef, focusInvalid: () => setTick((n) => n + 1) };
}
