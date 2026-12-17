import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Card, CardHead } from './Card.tsx';

afterEach(cleanup);

describe('Card', () => {
  it('draws the ink look as a 2 px text outline and the raised look on surface-raised', () => {
    const { container } = render(
      <>
        <Card tone="ink">a</Card>
        <Card tone="raised">b</Card>
      </>,
    );
    const [ink, raised] = Array.from(container.children);
    expect(ink?.className).toContain('border-2 border-text');
    expect(raised?.className).toContain('bg-surface-raised');
    expect(raised?.className).toContain('shadow-pop');
  });

  it('pads 24 px, 16 px on a phone', () => {
    const { container } = render(<Card>x</Card>);
    expect(container.firstElementChild?.className).toContain('p-6 max-sm:p-4');
  });

  it('CardHead puts the title first and the one link last on 24 px padding', () => {
    render(<CardHead id="t" title="Thin evidence" action={<button type="button">All 12 candidates</button>} />);
    const heading = screen.getByRole('heading', { name: 'Thin evidence' });
    expect(heading.id).toBe('t');
    const head = heading.parentElement;
    expect(head?.className).toContain('p-6');
    expect(head?.lastElementChild).toBe(screen.getByRole('button', { name: 'All 12 candidates' }));
  });
});

const cardClasses = (text: string) => screen.getByText(text).closest('.rounded-card')?.className.split(' ') ?? [];

describe('Card tones for the last hand-built boxes (AIV-P1-524)', () => {
  it('a menu never clips its focus rings; a panel is ink-filled; a dock is square and edge to edge below lg', () => {
    render(
      <>
        <Card tone="menu">Menu</Card>
        <Card tone="panel">Step</Card>
        <Card as="aside" tone="dock" aria-label="Apply">
          Bar
        </Card>
      </>,
    );
    expect(cardClasses('Menu')).not.toContain('overflow-hidden');
    expect(cardClasses('Step')).toEqual(expect.arrayContaining(['bg-panel', 'text-on-panel', 'overflow-hidden']));
    expect(screen.getByRole('complementary', { name: 'Apply' }).className).toContain('max-lg:rounded-none');
  });
});
