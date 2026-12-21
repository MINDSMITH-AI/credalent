/** Moves the focus to a field and brings it into view (AIV-P1-288); jsdom has no scrollIntoView. */
export const focusNow = (element: HTMLElement | null) => {
  element?.focus();
  element?.scrollIntoView?.({ block: 'center' });
};
