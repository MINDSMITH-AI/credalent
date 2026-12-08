// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useSectionInView } from './useSectionInView.ts';

// AIV-P1-108: which settings section the nav marks. jsdom lays nothing out, so each section's box is set by hand.
const IDS = ['branding', 'members', 'defaults', 'integrations'];
const tops: Record<string, number> = {};
const height = 300;

function layout(at: Record<string, number>) {
  Object.assign(tops, at);
  for (const id of IDS) {
    let section = document.getElementById(id);
    if (!section) {
      section = document.createElement('section');
      section.id = id;
      document.body.append(section);
    }
    section.getBoundingClientRect = () => ({ top: tops[id] ?? 0, bottom: (tops[id] ?? 0) + height }) as DOMRect;
  }
}

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  window.location.hash = '';
});

describe('useSectionInView', () => {
  it('marks the last section whose top has passed the upper third, and follows the scroll', () => {
    layout({ branding: -700, members: -380, defaults: 100, integrations: 420 });
    const { result } = renderHook(() => useSectionInView(IDS));
    expect(result.current).toBe('defaults');
    act(() => {
      layout({ defaults: 500, members: 20, integrations: 800 });
      document.dispatchEvent(new Event('scroll'));
    });
    expect(result.current).toBe('members');
  });

  it('marks the first section at the top of the page', () => {
    layout({ branding: 24, members: 400, defaults: 900, integrations: 1300 });
    expect(renderHook(() => useSectionInView(IDS)).result.current).toBe('branding');
  });

  it('at the end of the page, a short last section the address names wins', () => {
    // The page cannot scroll further: Integrations ends inside the viewport but never reaches the upper third.
    layout({ branding: -1200, members: -900, defaults: 100, integrations: window.innerHeight - height });
    const { result } = renderHook(() => useSectionInView(IDS));
    expect(result.current).toBe('defaults');
    act(() => {
      window.location.hash = '#integrations';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(result.current).toBe('integrations');
  });
});
