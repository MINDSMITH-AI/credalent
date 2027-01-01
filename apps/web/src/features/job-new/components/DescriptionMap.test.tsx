// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { DraftResult } from '../domain/draft.ts';
import { DescriptionMap } from './DescriptionMap.tsx';

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

// AIV-P1-697 Feature: the description on the left shows what became each competency, and what was left out and why.
// Synthetic text only.
const text = 'You will ship LLM assistants. You will build eval sets. 5+ years experience.';
const drafted = (
  over: Partial<Extract<DraftResult, { status: 'drafted' }>>,
): Extract<DraftResult, { status: 'drafted' }> => ({
  status: 'drafted',
  competencies: [],
  leftOutNonSkill: false,
  leftOutLine: null,
  guardNotes: [],
  jobType: 'ai_llm_engineering',
  industry: null,
  ...over,
});
const show = (result: Extract<DraftResult, { status: 'drafted' }> | null, shown = text, loading = false) =>
  render(
    <IntlProvider {...intl}>
      <DescriptionMap
        loading={loading}
        text={shown}
        citations={[
          { start: 0, end: 29, sourceId: 'a' },
          { start: 30, end: 55, sourceId: 'b' },
        ]}
        numbers={{ a: 1, b: 2 }}
        names={{ a: 'LLM systems in production', b: 'Evaluation' }}
        leftOut={result}
      />
    </IntlProvider>,
  );

describe('Scenario: Each line that became a competency is highlighted with its number', () => {
  it('links each number to its competency, before the highlighted line, and passes axe', async () => {
    const { container } = show(drafted({}));
    expect(screen.getByRole('heading', { name: 'Your description' })).toBeTruthy();
    const first = screen.getByRole('link', { name: 'Go to competency 1, LLM systems in production' });
    expect(first.getAttribute('href')).toBe('#competency-a');
    expect(first.textContent).toBe('1');
    expect(screen.getByRole('link', { name: 'Go to competency 2, Evaluation' }).getAttribute('href')).toBe(
      '#competency-b',
    );
    expect([...container.querySelectorAll('mark')].map((m) => m.textContent)).toEqual([
      'cited from your description You will ship LLM assistants.',
      'cited from your description You will build eval sets.',
    ]);
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it('draws nothing before a draft, and nothing when there is neither text nor a line left out', () => {
    expect(show(null).container.textContent).toBe('');
    cleanup();
    expect(show(drafted({}), '').container.textContent).toBe('');
  });

  // The wait is announced once, by the competency column's own status line.
  it('while drafting, marks the card busy and shows no earlier draft', () => {
    const { container } = show(drafted({}), text, true);
    expect(container.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
    expect(screen.queryByRole('status')).toBeNull();
    expect(container.querySelector('mark')).toBeNull();
  });
});

describe('Scenario: A line left out is struck through, and why is said under the text', () => {
  it('strikes the left-out line where the description holds it, and keeps the reasons after a refresh with no text', () => {
    const notes = drafted({ guardNotes: [{ kind: 'left_out', line: '5+ years experience.', reason: 'years' }] });
    const { container } = show(notes);
    expect([...container.querySelectorAll('s')].map((s) => s.textContent)).toEqual(['5+ years experience.']);
    expect(screen.getByText('Left out: “5+ years experience.” It asks for years, not work.')).toBeTruthy();
    cleanup();
    show(notes, '');
    expect(screen.getByText('Left out: “5+ years experience.” It asks for years, not work.')).toBeTruthy();
  });
});

// AIV-P1-781 (F72). SAFETY: mutation check: unusedLines returning [] -> this test failed.
describe('Scenario: Every line is accounted for', () => {
  it('lists each line that is neither highlighted nor struck out as not used, and passes axe', async () => {
    const extra = 'Requirements:\n- Clear written English\n- SQL for reports';
    const { container } = show(
      drafted({ guardNotes: [{ kind: 'left_out', line: '5+ years experience.', reason: 'years' }] }),
      `${text}\n${extra}`,
    );
    expect(screen.getByText('2 lines not used, in full or in part')).toBeTruthy();
    expect([...(container.querySelector('details')?.querySelectorAll('li') ?? [])].map((li) => li.textContent)).toEqual(
      ['Clear written English', 'SQL for reports'],
    );
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it('says nothing when every line is used or left out', () => {
    const { container } = show(
      drafted({ guardNotes: [{ kind: 'left_out', line: '5+ years experience.', reason: 'years' }] }),
    );
    expect(container.querySelector('details')).toBeNull();
  });
});

// AIV-P1-773 Scenario: The line is named on the review step. Synthetic text only.
describe('Scenario: A line that asks for a protected trait is quoted under "Left out, and why"', () => {
  const line = 'Male candidates only, aged 25 to 35, single, Arab nationals preferred.';
  const photo = 'Attach a recent photo.';
  it('quotes it, says what it asks about and that the description is published as written, and passes axe', async () => {
    const { container } = show(
      drafted({
        leftOutNonSkill: true,
        guardNotes: [
          { kind: 'protected', line, asks: ['gender', 'age', 'marital', 'nationality'], dropped: ['Regional fit'] },
          { kind: 'protected', line: photo, asks: ['photo'], dropped: [] },
        ],
      }),
      `${text} ${line} ${photo}`,
    );
    expect(screen.getByRole('heading', { name: 'Left out, and why' })).toBeTruthy();
    expect(
      screen.getByText(
        `Left out of scoring: “${line}” It asks for a gender, an age, a marital status, and a nationality, which says nothing about the work. Also left out: Regional fit, which rested on this line alone.`,
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Left out of scoring: “Attach a recent photo.” It asks for a photo, which says nothing about the work.',
      ),
    ).toBeTruthy();
    // Said once, for both lines, and true whether or not the job is listed: a suggestion, not an order.
    expect(
      screen.getAllByText('They ask for something other than the work. Consider removing them.', {
        exact: false,
      }),
    ).toHaveLength(1);
    expect(container.textContent).toContain(
      'Where candidates can see this job’s description, they read these lines as written.',
    );
    // Struck through in the description, and the generic "left out a line" text is not added.
    expect([...container.querySelectorAll('s')].map((s) => s.textContent)).toEqual([line, photo]);
    expect(screen.queryByText(/such as a nationality or an age/)).toBeNull();
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it('a line left out for two reasons is listed once for each', () => {
    const both = 'Male candidates with 5+ years experience only.';
    show(
      drafted({
        guardNotes: [
          { kind: 'left_out', line: both, reason: 'years' },
          { kind: 'protected', line: both, asks: ['gender'], dropped: [] },
        ],
      }),
    );
    expect(screen.getAllByRole('listitem').filter((li) => li.textContent?.includes(both))).toHaveLength(2);
  });
});

describe('Feature: Left out, and why (AIV-P1-484, AIV-P1-697)', () => {
  it('names each line left out with its reason, without the generic text', () => {
    show(
      drafted({
        leftOutNonSkill: true,
        guardNotes: [
          { kind: 'renamed', from: 'GCC payments experience', to: 'GCC payments' },
          { kind: 'left_out', line: 'Must have worked at a big tech company.', reason: 'pedigree' },
          { kind: 'left_out', line: '5+ years experience.', reason: 'years' },
        ],
      }),
    );
    expect(
      screen.getByText(
        'Left out: “Must have worked at a big tech company.” It asks for a kind of employer or school, not a competency.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Left out: “5+ years experience.” It asks for years, not work.')).toBeTruthy();
    expect(screen.queryByText(/such as a nationality or an age/)).toBeNull();
  });

  it('keeps the generic text only when the model refused with no line and the guard named none', () => {
    show(drafted({ leftOutNonSkill: true }));
    expect(screen.getByText(/such as a nationality or an age/)).toBeTruthy();
  });

  // SAFETY: mutation check: the guardNotes.some(left_out) test replaced by guardNotes.length === 0 -> this test failed
  it('keeps the generic text when the model refused with no line and the guard only renamed an item', () => {
    show(
      drafted({
        leftOutNonSkill: true,
        guardNotes: [{ kind: 'renamed', from: 'GCC payments experience', to: 'GCC payments' }],
      }),
    );
    expect(screen.getByText(/such as a nationality or an age/)).toBeTruthy();
  });

  it('names a place or time reason', () => {
    show(
      drafted({
        leftOutNonSkill: true,
        guardNotes: [
          { kind: 'left_out', line: 'UAE experience is required.', reason: 'place' },
          { kind: 'left_out', line: 'Relevant experience.', reason: 'time' },
        ],
      }),
    );
    expect(screen.getByText('Left out: “UAE experience is required.” It names a place, not work.')).toBeTruthy();
    expect(screen.getByText('Left out: “Relevant experience.” It asks for time spent, not work.')).toBeTruthy();
  });

  it("still names the model's own refusal line", () => {
    show(drafted({ leftOutNonSkill: true, leftOutLine: 'Must be under 40 and a UAE national.' }));
    expect(
      screen.getByText(
        'Left out: “Must be under 40 and a UAE national.” It asks for something other than a competency. Candidates are judged on evidence of their work.',
      ),
    ).toBeTruthy();
  });
});

// QA 1 Jan 2027, R12: the description says each need twice; the sentence that is a competency's own name was "not used",
// and the years line was both a competency's highlight and left out.
describe('the description never contradicts the draft', () => {
  const prose = 'You lead discovery interviews with merchants every month.';
  const years = 'Must have: 5 years as a product owner or product manager.';
  const jd = `${prose} ${years} Customer discovery interviews. Stakeholder communication. Arabic.`;
  const at = (quote: string, sourceId: string) => ({
    start: jd.indexOf(quote),
    end: jd.indexOf(quote) + quote.length,
    sourceId,
  });
  const names = {
    a: 'Backlog management',
    b: 'Customer discovery interviews',
    c: 'Stakeholder communication',
    d: 'Arabic language skills',
  };
  const map = () =>
    render(
      <IntlProvider {...intl}>
        <DescriptionMap
          loading={false}
          text={jd}
          citations={[at(prose, 'b'), at(years, 'a')]}
          numbers={{ a: 1, b: 2, c: 3, d: 4 }}
          names={names}
          leftOut={drafted({ leftOutNonSkill: true, leftOutLine: years })}
        />
      </IntlProvider>,
    );
  it('lists no line as not used that is a competency by name', () => {
    expect([...map().container.querySelectorAll('details li')].map((li) => li.textContent)).toEqual([]);
  });
  it('never highlights a line it says was left out', () => {
    expect([...map().container.querySelectorAll('mark')].some((m) => m.textContent?.includes('5 years'))).toBe(false);
  });
});
