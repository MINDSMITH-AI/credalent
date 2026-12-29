// A preview opens below a long form: take the reader to it. Module level, so it runs only as the preview opens.
export const reveal = (node: HTMLElement | null) => {
  node?.focus({ preventScroll: true });
  node?.scrollIntoView?.({ block: 'center' });
};
