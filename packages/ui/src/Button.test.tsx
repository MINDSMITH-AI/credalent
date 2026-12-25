import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { contrast, resolveColour, stylesCss, tokens, type Theme } from '../test/theme.ts';
import { Button, type ButtonSize } from './Button.tsx';

const classesOf = (el: HTMLElement) => el.className.split(' ');

describe('Button', () => {
  it('follows Credalent Blue: secondary has the control shadow, large is 52px 16px, disabled drops the shadow', () => {
    render(
      <>
        <Button>Secondary</Button>
        <Button size="large">Large</Button>
        <Button variant="primary" disabled>
          Off
        </Button>
      </>,
    );
    expect(classesOf(screen.getByRole('button', { name: 'Secondary' }))).toEqual(
      expect.arrayContaining(['border-border-strong', 'shadow-control', 'font-bold']),
    );
    expect(classesOf(screen.getByRole('button', { name: 'Large' }))).toEqual(
      expect.arrayContaining(['h-13', 'px-5.5', 'text-card']),
    );
    expect(classesOf(screen.getByRole('button', { name: 'Off' }))).toContain('disabled:shadow-none');
  });

  it('primary, secondary and ghost carry their own classes', () => {
    render(
      <>
        <Button variant="primary">P</Button>
        <Button variant="secondary">S</Button>
        <Button variant="ghost">G</Button>
        <Button variant="destructive">D</Button>
      </>,
    );
    expect(classesOf(screen.getByRole('button', { name: 'P' }))).toEqual(
      expect.arrayContaining(['bg-action', 'text-on-action', 'shadow-action']),
    );
    expect(classesOf(screen.getByRole('button', { name: 'S' }))).toEqual(
      expect.arrayContaining(['bg-surface', 'border-border-strong']),
    );
    expect(classesOf(screen.getByRole('button', { name: 'G' }))).toEqual(
      expect.arrayContaining(['bg-transparent', 'border-transparent']),
    );
    expect(classesOf(screen.getByRole('button', { name: 'D' }))).toEqual(
      expect.arrayContaining(['bg-surface', 'text-err-text']),
    );
  });

  it('a disabled button is skipped by Tab, keeps its label and says it is disabled', async () => {
    render(
      <>
        <Button disabled>Unavailable</Button>
        <Button>Next</Button>
      </>,
    );
    const off = screen.getByRole('button', { name: 'Unavailable' });
    expect(off).toHaveProperty('disabled', true);
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Next' }));
  });

  it('is a real button that does not submit forms by default', () => {
    render(<Button>Cancel</Button>);
    expect(screen.getByRole('button', { name: 'Cancel' }).getAttribute('type')).toBe('button');
  });

  it('activates with the keyboard', async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save</Button>);
    await userEvent.tab();
    await userEvent.keyboard('{Enter} ');
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  // SAFETY: mutation check: primary text-on-action -> text-bg, and --color-on-action -> var(--bg) -> both themes failed
  describe('Scenario Outline: Controls use the token values, not literals', () => {
    it.each<[Theme, string, string]>([
      ['light', '#315AEB', '#FFFFFF'],
      ['dark', '#315AEB', '#FFFFFF'],
    ])('%s: a primary background is action %s and its text is on-action %s', (theme, action, onAction) => {
      render(<Button variant="primary">Confirm move</Button>);
      const classes = classesOf(screen.getByRole('button'));
      expect(classes).toEqual(expect.arrayContaining(['bg-action', 'text-on-action']));
      expect(resolveColour('bg-action', theme)).toBe(action);
      expect(resolveColour('text-on-action', theme)).toBe(onAction);
    });
  });

  // SAFETY: mutation check: touch h-11 -> h-10 -> the touch row failed
  // SAFETY: mutation check: whitespace-nowrap back in the base classes -> this test failed (the wrap size stayed one line,
  // shell-mobile 200% zoom, AIV-P1-458)
  it('wrap grows with its text from 44px, never a fixed height (AIV-P2-029)', () => {
    render(<Button size="wrap">Why is the first candidate ranked above the second?</Button>);
    const classes = classesOf(screen.getByRole('button'));
    expect(classes).toContain('min-h-11');
    expect(classes).toContain('whitespace-normal');
    expect(classes).not.toContain('whitespace-nowrap');
    expect(classes.filter((c) => /^h-\d/.test(c))).toEqual([]);
  });

  describe('Scenario Outline: Control heights follow the size scale', () => {
    it.each<[ButtonSize, number]>([
      ['compact', 44],
      ['standard', 44],
      ['touch', 44],
      ['large', 52],
    ])('%s is %ipx high with a 10px radius', (size, px) => {
      render(<Button size={size}>Move</Button>);
      const classes = classesOf(screen.getByRole('button'));
      expect(classes).toContain(`h-${px / 4}`); // Tailwind spacing is 4px per step
      if (size !== 'compact') expect(tokens.control[size]).toBe(`${px}px`);
      expect(classes).toContain('rounded-control');
      expect(stylesCss).toMatch(/--radius-control:\s*var\(--radius-control\);/);
      expect(tokens.radius['control']).toBe('10px');
    });

    // AIV-P1-530. SAFETY: mutation check: compact back to `h-9` -> this and the compact row failed
    it('compact is 36px only inside a dense table with a fine pointer', () => {
      render(<Button size="compact">Move</Button>);
      const classes = classesOf(screen.getByRole('button'));
      expect(classes).toContain('in-data-dense:pointer-fine:h-9');
      expect(classes).not.toContain('h-9');
      expect(tokens.control['compact']).toBe('36px');
    });

    it('grows to 44px on a coarse pointer at every size', () => {
      render(<Button size="compact">Move</Button>);
      expect(classesOf(screen.getByRole('button'))).toContain('pointer-coarse:min-h-11');
    });
  });

  // SAFETY: mutation check: removed aria-disabled -> failed; text-3 lightened to #8A8490 -> contrast failed
  describe('Scenario: Disabled reads as unavailable', () => {
    it('is not focusable by click or Tab and has aria-disabled', async () => {
      const onClick = vi.fn();
      render(
        <Button disabled onClick={onClick}>
          Unavailable
        </Button>,
      );
      const button = screen.getByRole('button', { name: 'Unavailable' });
      await userEvent.click(button);
      expect(onClick).not.toHaveBeenCalled();
      expect(document.activeElement).not.toBe(button);
      await userEvent.tab();
      expect(document.activeElement).not.toBe(button);
      expect(button.getAttribute('aria-disabled')).toBe('true');
    });

    it.each<Theme>(['light', 'dark'])('keeps at least 4.5:1 text contrast in %s', (theme) => {
      render(<Button disabled>Unavailable</Button>);
      const classes = classesOf(screen.getByRole('button'));
      expect(classes).toEqual(expect.arrayContaining(['disabled:text-text-3', 'disabled:bg-surface-subtle']));
      const text = resolveColour('text-text-3', theme) ?? '';
      const ground = resolveColour('bg-surface-subtle', theme) ?? '';
      expect(contrast(text, ground)).toBeGreaterThanOrEqual(4.5);
    });
  });

  it('iconOnly is a 44px square for an icon with an aria-label', () => {
    render(
      <Button size="iconOnly" aria-label="Close">
        x
      </Button>,
    );
    const classes = classesOf(screen.getByRole('button', { name: 'Close' }));
    expect(classes).toContain('size-11');
    expect(classes.some((c) => /^p[xy]?-/.test(c))).toBe(false);
  });

  it('takes a passed aria-disabled, keeps the button focusable and draws it unavailable', async () => {
    render(<Button aria-disabled>Save</Button>);
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.className).toContain('aria-disabled:text-text-3');
    await userEvent.tab();
    expect(document.activeElement).toBe(button);
  });
});
