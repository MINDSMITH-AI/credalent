import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(cleanup); // Vitest globals are off, so Testing Library cannot register its own cleanup.

// jsdom has no pointer capture; Radix Toast's swipe handling calls it.
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};

// jsdom has no matchMedia; AssistantDrawer reads it. Every query is false (desktop width) unless a test stubs it.
window.matchMedia ??= (media) =>
  ({ matches: false, media, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList;

// jsdom has no layout; Radix Select scrolls the chosen item into view and observes sizes (Select, ToolbarSelect).
Element.prototype.scrollIntoView ??= () => {};
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
