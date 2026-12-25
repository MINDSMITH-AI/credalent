import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { contrast, resolveColour, type Theme } from '../test/theme.ts';
import { EvidenceHighlight } from './EvidenceHighlight.tsx';
import { ProvenanceTag, type Provenance } from './ProvenanceTag.tsx';
import { StrengthMeter, type Strength } from './StrengthMeter.tsx';
import { ValueBasis, type ValueBasisKind } from './ValueBasis.tsx';

const themes: Theme[] = ['light', 'dark'];
const classesOf = (el: Element) => (el.getAttribute('class') ?? '').split(' ');
const classesUnder = (el: Element) => [el, ...el.querySelectorAll('*')].flatMap(classesOf);
/** The `<prefix>-<token>` class on an element, e.g. bg-ok-bg. */
const tokenClass = (el: Element, prefix: 'bg' | 'text') =>
  classesOf(el).find((c) => c.startsWith(`${prefix}-`) && resolveColour(c, 'light') !== undefined) ?? '';

// Never called: tsc (pnpm typecheck) fails if `basis` becomes optional, because the expect-error goes unused.
// SAFETY: mutation check: basis -> basis? -> pnpm typecheck failed (unused @ts-expect-error)
function withoutBasis() {
  // @ts-expect-error basis is required
  return <ValueBasis label="Observed" />;
}
void withoutBasis;

// SAFETY: mutation check: projection border-dashed -> border-solid -> the Projection row failed
describe('Scenario Outline: Every value carries its basis', () => {
  it.each<[ValueBasisKind, string, string]>([
    ['observed', 'Observed', 'bg-text'],
    ['baseline', 'Baseline', 'border-text-2'],
    ['projection', 'Projection', 'border-dashed'],
    ['not-available', 'Not yet available', 'border-t-2'],
  ])('%s: the marker reads "%s" next to its own shape', (basis, label, shape) => {
    const { container } = render(<ValueBasis basis={basis} label={label} />);
    expect(container.textContent).toBe(label);
    const marker = container.querySelector('[aria-hidden="true"]');
    expect(marker && classesOf(marker)).toContain(shape);
  });
});

const provenances: [Provenance, string][] = [
  ['corroborated', 'Confirmed by a second source'],
  ['submitted', 'Sent by the candidate'],
  ['interviewer', "Interviewer's word"],
  ['claim', 'Claim awaiting validation'],
  ['contradictory', 'Contradictory'],
  ['awaiting-defence', 'To check in interview'],
];

describe('Scenario Outline: Provenance is an icon and a word', () => {
  it.each(provenances)('%s shows its icon and the words "%s"', (provenance, label) => {
    const { container } = render(<ProvenanceTag provenance={provenance} label={label} />);
    expect(container.textContent).toBe(label);
    expect(container.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  // SAFETY: mutation check: submitted icon -> the corroborated path -> this test failed
  it('the meaning survives in greyscale: every provenance has a different icon shape', () => {
    const shapes = provenances.map(([provenance, label]) => {
      const { container, unmount } = render(<ProvenanceTag provenance={provenance} label={label} />);
      const svg = container.querySelector('svg')?.innerHTML;
      unmount();
      return svg;
    });
    expect(new Set(shapes).size).toBe(provenances.length);
  });

  // SAFETY: mutation check: claim text-warn-text -> text-warn-border -> both claim rows failed
  it.each(themes.flatMap((theme) => provenances.map(([p, l]) => [theme, p, l] as const)))(
    '%s: %s text keeps at least 4.5:1 on its ground',
    (theme, provenance, label) => {
      const { container } = render(<ProvenanceTag provenance={provenance} label={label} />);
      const chip = container.firstElementChild as Element;
      const text = resolveColour(tokenClass(chip, 'text'), theme) ?? '';
      const ground = resolveColour(tokenClass(chip, 'bg'), theme) ?? '';
      expect(contrast(text, ground)).toBeGreaterThanOrEqual(4.5);
    },
  );
});

const strengths: [Strength, string, number][] = [
  ['strong', 'Strong', 3],
  ['medium', 'Medium', 2],
  ['supporting', 'Supporting', 1],
  ['claim', 'Claim only', 0],
  ['none', 'No evidence yet', 0],
];

describe('Scenario: Strength is neutral ink', () => {
  // SAFETY: mutation check: filled segment bg-text -> bg-ok-text -> every row but Claim only failed
  it.each(strengths)('%s reads "%s" with %i of 3 segments in ink and no status colour', (strength, label, on) => {
    const { container } = render(
      <StrengthMeter strength={strength} label={label} countsAsZeroLabel="Counts as zero" />,
    );
    expect(screen.getByText(label)).toBeTruthy();
    const segments = [...container.querySelectorAll('[aria-hidden="true"] > span:not([data-dash])')];
    expect(segments).toHaveLength(3);
    expect(segments.filter((s) => tokenClass(s, 'bg') !== '')).toHaveLength(on);
    expect(classesUnder(container).filter((c) => /-(ok|warn|err|info)-/.test(c))).toEqual([]);
  });

  // SAFETY: mutation check: filled segment bg-text -> bg-border-strong -> both rows failed
  it.each(themes)('%s: a filled segment keeps at least 3:1 on the surface', (theme) => {
    const { container } = render(<StrengthMeter strength="strong" label="Strong" />);
    const filled = tokenClass(container.querySelector('[aria-hidden="true"] > span') as Element, 'bg');
    expect(
      contrast(resolveColour(filled, theme) ?? '', resolveColour('bg-surface', theme) ?? ''),
    ).toBeGreaterThanOrEqual(3);
  });

  // SAFETY: mutation check: the claim's `score-hatch` class removed -> this test failed (a claim drew the same empty meter as nothing)
  it('AIV-P1-324: a claim draws a hatched segment and nothing cited an empty meter with a dash, so they differ', () => {
    const claim = render(<StrengthMeter strength="claim" label="Claim only" />).container;
    const none = render(<StrengthMeter strength="none" label="No evidence yet" />).container;
    expect(claim.querySelectorAll('.score-hatch')).toHaveLength(1);
    expect(claim.textContent).toBe('Claim only');
    expect(none.querySelectorAll('.score-hatch')).toHaveLength(0);
    expect(none.querySelector('[data-dash]')).not.toBeNull();
    expect(claim.querySelector('[data-dash]')).toBeNull();
    expect(none.textContent).toContain('No evidence yet');
  });

  it('"Claim only" can show "Counts as zero", other strengths never do', () => {
    const { rerender } = render(
      <StrengthMeter strength="claim" label="Claim only" countsAsZeroLabel="Counts as zero" />,
    );
    expect(screen.getByText('Counts as zero')).toBeTruthy();
    rerender(<StrengthMeter strength="claim" label="Claim only" />);
    expect(screen.queryByText('Counts as zero')).toBeNull();
    rerender(<StrengthMeter strength="supporting" label="Supporting" countsAsZeroLabel="Counts as zero" />);
    expect(screen.queryByText('Counts as zero')).toBeNull();
  });
});

const text = 'In the public repository she authored 412 of 460 commits, with a golden set of 200 questions.';
const cited = 'authored 412 of 460 commits';
const start = text.indexOf(cited);

describe('Scenario: The highlighter marks cited evidence only', () => {
  it('marks only the cited span, labelled "cited evidence", in the hl tokens', () => {
    const { container } = render(
      <p>
        <EvidenceHighlight
          text={text}
          citations={[{ start, end: start + cited.length, sourceId: 'src_1' }]}
          markLabel="cited evidence"
          source="checkout-suite · CI logs"
        />
      </p>,
    );
    const marks = container.querySelectorAll('mark');
    expect(marks).toHaveLength(1);
    const mark = marks[0] as HTMLElement;
    const label = mark.querySelector('.sr-only');
    expect(label?.textContent).toBe('cited evidence ');
    expect(mark.textContent).toBe(`cited evidence ${cited}`);
    expect(container.textContent).toBe(text.replace(cited, `cited evidence ${cited}`) + 'checkout-suite · CI logs');
    expect(mark.dataset['sourceId']).toBe('src_1');
    expect(classesOf(mark)).toEqual(expect.arrayContaining(['bg-hl', 'text-hl-text']));
    // SAFETY: mutation check: removed underline -> this test failed
    expect(classesOf(mark)).toEqual(expect.arrayContaining(['underline', 'decoration-hl-text'])); // WCAG 1.4.1
    expect(resolveColour('bg-hl', 'light')).toBe('#D5F6EB');
    expect(resolveColour('bg-hl', 'dark')).toBe('#0F4A40');
  });

  it.each(themes)('%s: highlighted text keeps at least 4.5:1 on hl', (theme) => {
    expect(
      contrast(resolveColour('text-hl-text', theme) ?? '', resolveColour('bg-hl', theme) ?? ''),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('marks several citations in order, whatever order they arrive in', () => {
    const { container } = render(
      <EvidenceHighlight
        text={text}
        citations={[
          { start: text.indexOf('200'), end: text.indexOf('200') + 3, sourceId: 'b' },
          { start, end: start + cited.length, sourceId: 'a' },
        ]}
        markLabel="cited evidence"
        source="checkout-suite · CI logs"
      />,
    );
    expect([...container.querySelectorAll('mark')].map((m) => m.dataset['sourceId'])).toEqual(['a', 'b']);
  });

  // SAFETY: mutation check: c.end <= text.length -> c.end < text.length -> the "to the last character" row failed
  // SAFETY: mutation check: c.start >= previous end -> > -> the "from the first character" and "adjacent" rows failed
  it.each([
    ['from the first character', [{ start: 0, end: 2, sourceId: 'a' }], ['In']],
    ['to the last character', [{ start: text.length - 10, end: text.length, sourceId: 'a' }], ['questions.']],
    [
      'adjacent',
      [
        { start: 0, end: 2, sourceId: 'a' },
        { start: 2, end: 6, sourceId: 'b' },
      ],
      ['In', ' the'],
    ],
  ])('accepts a citation %s', (_, citations, expected) => {
    const warn = vi.spyOn(console, 'warn');
    const { container } = render(
      <EvidenceHighlight
        text={text}
        citations={citations}
        markLabel="cited evidence"
        source="checkout-suite · CI logs"
      />,
    );
    expect([...container.querySelectorAll('mark')].map((m) => m.textContent?.replace('cited evidence ', ''))).toEqual(
      expected,
    );
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('Scenario: A citation outside the text is rejected', () => {
  afterEach(() => vi.restoreAllMocks());

  // SAFETY: mutation check: removed c.end <= text.length -> the beyond-the-end row failed
  // SAFETY: mutation check: removed the surrogate check -> the splitting-a-character row failed
  // SAFETY: mutation check: logged `text` instead of textLength -> every row failed
  it.each([
    ['beyond the end', text, [{ start: 10, end: text.length + 1, sourceId: 'a' }]],
    [
      'overlapping',
      text,
      [
        { start: 0, end: 10, sourceId: 'a' },
        { start: 5, end: 12, sourceId: 'b' },
      ],
    ],
    ['empty', text, [{ start: 4, end: 4, sourceId: 'a' }]],
    ['splitting a character', 'a😀b', [{ start: 2, end: 4, sourceId: 'a' }]],
  ])('%s: renders the plain text and warns without the text content', (_, body, citations) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { container } = render(
      <EvidenceHighlight
        text={body}
        citations={citations}
        markLabel="cited evidence"
        source="checkout-suite · CI logs"
      />,
    );
    expect(container.querySelector('mark')).toBeNull();
    expect(container.textContent).toBe(body);
    expect(warn).toHaveBeenCalledOnce();
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).not.toContain('repository');
    expect(logged).not.toContain('😀');
  });
});

describe('Scenario: A highlight always carries its source (AIV-P1-520)', () => {
  // SAFETY: mutation check: removed the `sourced` test -> the empty-source row failed (a mark with no source line)
  it.each([
    ['empty', ''],
    ['false', false as const],
  ])('a %s source draws plain text, no mark and no source line', (_n, source) => {
    const { container } = render(
      <EvidenceHighlight
        text={text}
        citations={[{ start, end: start + cited.length, sourceId: 's' }]}
        markLabel="cited evidence"
        source={source}
      />,
    );
    expect(container.querySelector('mark')).toBeNull();
    expect(container.textContent).toBe(text);
  });

  it('draws the source line in mono after the text, and omits the source when a citation is invalid', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ok = render(
      <EvidenceHighlight
        text={text}
        citations={[{ start, end: start + cited.length, sourceId: 's' }]}
        markLabel="cited evidence"
        source="checkout-suite · CI logs"
      />,
    );
    const line = ok.getByText('checkout-suite · CI logs');
    expect(line.className).toContain('font-mono');
    expect(line.className).toContain('text-text-2');
    cleanup();
    const bad = render(
      <EvidenceHighlight text={text} citations={[{ start: 5, end: 999, sourceId: 's' }]} markLabel="m" source="SRC" />,
    );
    expect(bad.container.textContent).toBe(text);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('SRC');
    warn.mockRestore();
  });

  // SAFETY: mutation check: dropped `sorted.length > 0` from `sourced` -> this test failed (a source line with nothing cited)
  it('no citation drawn, no source line', () => {
    const { container } = render(<EvidenceHighlight text="plain words" citations={[]} markLabel="m" source="repo" />);
    expect(container.textContent).toBe('plain words');
  });

  it('typecheck: source is required', () => {
    // @ts-expect-error source is a required prop: a highlight with nothing to inspect does not compile
    const element = <EvidenceHighlight text="a" citations={[]} markLabel="m" />;
    expect(element).toBeTruthy();
  });
});

const leads = { a: <a href="#a">1</a>, b: <a href="#b">2</a> };

describe('Scenario: Each highlight can lead with what it backs (AIV-P1-697)', () => {
  it('draws the lead just before its mark, for each citation, and none when the highlight falls back to plain text', () => {
    const body = 'You ship assistants. You run evals.';
    const citations = [
      { start: 0, end: 20, sourceId: 'a' },
      { start: 21, end: 35, sourceId: 'b' },
    ];
    const { container } = render(
      <EvidenceHighlight
        text={body}
        citations={citations}
        markLabel="cited"
        source="Your job description"
        leads={leads}
      />,
    );
    const links = [...container.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['#a', '#b']);
    for (const link of links) expect(link.nextElementSibling?.tagName).toBe('MARK');
    cleanup();
    const plain = render(
      <EvidenceHighlight text={body} citations={citations} markLabel="cited" source="" leads={leads} />,
    );
    expect(plain.container.querySelector('a')).toBeNull();
  });
});

describe('Scenario: A span can be drawn struck through, never over cited words (AIV-P1-697)', () => {
  it('strikes the span given, keeps the text whole, and leaves one overlapping a citation plain', () => {
    const body = 'You ship assistants. 5+ years experience.';
    const { container } = render(
      <EvidenceHighlight
        text={body}
        citations={[{ start: 0, end: 20, sourceId: 'a' }]}
        markLabel="cited"
        source="Your job description"
        struck={[
          { start: 21, end: 41 },
          { start: 5, end: 12 },
        ]}
      />,
    );
    expect([...container.querySelectorAll('s')].map((s) => s.textContent)).toEqual(['5+ years experience.']);
    expect(container.querySelector('mark')?.textContent).toBe('cited You ship assistants.');
    expect(container.textContent).toBe(`cited ${body}Your job description`);
  });
});

const ringedHighlight = (selected: string | null) => (
  <EvidenceHighlight
    text="You ship assistants. You run evals."
    citations={[
      { start: 0, end: 20, sourceId: 'a' },
      { start: 21, end: 35, sourceId: 'b' },
    ]}
    markLabel="cited"
    source="Your job description"
    selected={selected}
  />
);

describe('Scenario: The open one of several highlights carries a ring, and stays identifiable (AIV-P1-698)', () => {
  it('rings only the selected source, keeping its underline, and rings none without one', () => {
    const { container, rerender } = render(ringedHighlight('b'));
    const ringed = container.querySelectorAll('mark[data-selected]');
    expect([...ringed].map((m) => m.getAttribute('data-source-id'))).toEqual(['b']);
    expect(ringed[0]?.className).toContain('data-selected:outline-brand');
    // A box-shadow ring vanishes under forced colours.
    expect(ringed[0]?.className).not.toContain('ring-');
    expect(ringed[0]?.className).toContain('underline');
    rerender(ringedHighlight(null));
    expect(container.querySelector('mark[data-selected]')).toBeNull();
  });
});
