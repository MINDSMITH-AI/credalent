// A preview opens below a long form: take the reader to it. Module level, so it runs only as the preview opens.
export const reveal = (node: HTMLElement | null) => {
  node?.focus({ preventScroll: true });
  node?.scrollIntoView?.({ block: 'center' });
};
// The shared PreviewBanner draws its own heading and takes no ref: find it from a wrapper.
export const revealHeading = (node: HTMLElement | null) => {
  const heading = node?.querySelector('h2');
  if (!heading) return;
  heading.tabIndex = -1;
  reveal(heading);
};
