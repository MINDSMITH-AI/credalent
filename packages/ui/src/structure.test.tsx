import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Accordion } from './Accordion.tsx';
import { Agent } from './Agent.tsx';
import { Chain } from './Chain.tsx';
import { Empty } from './Empty.tsx';
import { SourceLine } from './EvidenceHighlight.tsx';
import { Link } from './Link.tsx';
import { Note } from './Note.tsx';
import { PageHeader } from './PageHeader.tsx';
import { Panel } from './Panel.tsx';
import { Steps } from './Steps.tsx';
import { Tile } from './Tile.tsx';

describe('Credalent Blue structure', () => {
  it('Note carries an icon and a bold word with its tone, and ai uses only ai tokens', () => {
    const { container } = render(
      <Note tone="ai" lead="Suggested question.">
        Ask about the gap.
      </Note>,
    );
    expect(container.querySelector('svg')).not.toBeNull();
    expect(screen.getByText('Suggested question.').tagName).toBe('B');
    expect(container.firstElementChild?.className).toContain('bg-ai-bg');
  });

  it('Tile is decorative and takes its tone', () => {
    const { container } = render(<Tile tone="warn">i</Tile>);
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    expect(container.firstElementChild?.className).toContain('bg-warn-bg');
  });

  it('Agent reports the chosen suggestion, shows the actions and the confirm note', async () => {
    const onSelect = vi.fn();
    render(
      <Agent
        prompt="Ask"
        suggestions={[{ id: 'a', label: 'Who is strongest?' }]}
        onSelect={onSelect}
        actions={['Show a job’s ranking', 'Choose a candidate for interview']}
        confirmNote="Nothing changes until you confirm."
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Who is strongest?' }));
    expect(onSelect).toHaveBeenCalledWith('a');
    expect(screen.getByText('Show a job’s ranking').tagName).toBe('LI');
    expect(screen.getByText('Choose a candidate for interview')).toBeTruthy();
    expect(screen.getByText('Nothing changes until you confirm.')).toBeTruthy();
  });

  it('PageHeader puts no width limit on its description, so it wraps only when the window is narrow', () => {
    render(<PageHeader title="Jobs" description="6 active jobs." />);
    expect(screen.getByText('6 active jobs.').className).not.toContain('max-w-');
  });

  it('Agent offers at most two prompts, each a 44 px target', () => {
    const three = ['a', 'b', 'c'].map((id) => ({ id, label: `Prompt ${id}` }));
    render(<Agent prompt="Ask" suggestions={three} onSelect={() => undefined} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['Prompt a', 'Prompt b']);
    expect(buttons[0]?.className).toContain('min-h-11');
  });

  it('Empty shows heading, sentence and its action', () => {
    render(
      <Empty title="No jobs yet" action={<button type="button">Add job</button>}>
        Jobs appear here.
      </Empty>,
    );
    expect(screen.getByRole('heading', { name: 'No jobs yet' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add job' })).toBeTruthy();
  });

  // SAFETY: mutation check: dropped aria-current from the current step -> this test failed
  it('Steps marks only the current step with aria-current and numbers them', () => {
    render(<Steps label="Create a job" steps={['Role', 'Rubric', 'Review']} current={1} doneLabel="done" />);
    const items = screen.getAllByRole('listitem');
    expect(items.map((i) => i.getAttribute('aria-current'))).toEqual([null, 'step', null]);
    expect(items[0]?.textContent).toBe('1Roledone');
  });

  // SAFETY: mutation check: drew the third node without `verified` -> the "no Verified word" assertion failed
  it('Chain dashes the claim and draws the verified node only when verified', () => {
    const nodes = [
      { caption: 'Claim', line: '"Led the migration"' },
      { caption: 'Source', line: 'Commits 12 to 40' },
      { caption: 'Verified', line: 'Second source' },
    ];
    const { container, rerender } = render(<Chain label="How it became evidence" nodes={nodes} />);
    const cards = () => [...container.querySelectorAll('li > div')].map((d) => d.className);
    expect(cards()[0]).toContain('border-dashed');
    expect(cards()).toHaveLength(2);
    expect(container.textContent).not.toContain('Verified');
    rerender(<Chain label="How it became evidence" nodes={nodes} verified />);
    expect(cards()[2]).toContain('bg-ok-bg');
    expect(container.querySelectorAll('[data-part="verified-icon"]')).toHaveLength(1);
  });

  // SAFETY: mutation check: isVerified without `i >= 2` -> the two-node source was drawn verified and this test failed
  it('Chain never draws a source as verified: two nodes stay claim and source', () => {
    const nodes = [
      { caption: 'Claim', line: '"Led the migration"' },
      { caption: 'Source', line: 'Commits 12 to 40' },
    ];
    const { container } = render(<Chain label="How it became evidence" nodes={nodes} verified />);
    expect(container.querySelector('.bg-ok-bg')).toBeNull();
    expect(container.querySelector('[data-part="verified-icon"]')).toBeNull();
  });

  it('Panel renders eyebrow, headline, sentence and action on the ink panel', () => {
    const { container } = render(
      <Panel eyebrow="For recruiters" title="Hire on evidence" action={<button type="button">Start</button>}>
        One sentence.
      </Panel>,
    );
    expect(container.firstElementChild?.className).toContain('bg-panel');
    expect(screen.getByRole('heading', { name: 'Hire on evidence' })).toBeTruthy();
    expect(screen.getByText('For recruiters').className).toContain('text-brand-mint');
  });

  it('Panel inside a product page draws its headline as a 20 px section heading (AIV-P1-694)', () => {
    render(<Panel section title="Priya Nair" />);
    expect(screen.getByRole('heading', { level: 2, name: 'Priya Nair' }).className).toContain('text-section');
  });

  it('Link is an anchor with its href; SourceLine renders text', () => {
    render(
      <>
        <Link href="/jobs">Open</Link>
        <SourceLine>repo, 12 commits</SourceLine>
      </>,
    );
    expect(screen.getByRole('link', { name: 'Open' }).getAttribute('href')).toBe('/jobs');
    expect(screen.getByText('repo, 12 commits')).toBeTruthy();
  });

  it('Accordion row mode toggles from the 44 px button and keeps leading and action visible', async () => {
    render(
      <Accordion
        title="Task"
        toggleLabel="Show detail"
        leading={<Tile>i</Tile>}
        action={<Link href="https://example.com/x">Open</Link>}
      >
        <p>Detail</p>
      </Accordion>,
    );
    expect(screen.getByRole('link', { name: 'Open' })).toBeTruthy();
    const toggle = screen.getByRole('button', { name: 'Show detail' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByText('Detail').closest('[hidden]')).not.toBeNull();
    await userEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Detail').closest('[hidden]')).toBeNull();
  });
});
