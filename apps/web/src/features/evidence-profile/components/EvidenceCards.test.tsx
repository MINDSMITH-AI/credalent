// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DuplicateNote, DuplicateView } from '../domain/duplicates.ts';
import type { EvidenceCard } from '../domain/evidenceCards.ts';
import { EvidenceCards } from './EvidenceCards.tsx';

// AIV-P1-133: a source cited on two competencies carries its "Also submitted by another applicant" note on both cards,
// and "Resolve" opens one dialog. Synthetic cast only (docs/00-product/personas.md).
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const FLAG = '0190d4a2-0000-7000-8000-0000000f1a90';
const note: DuplicateNote = {
  flagId: FLAG,
  kind: 'portal_submission',
  label: 'Retrieval evaluation harness',
  name: 'Maria Santos',
  capturedAt: new Date('2026-11-14T08:00:00.000Z'),
  href: null,
  resolution: null,
};
const card = (competencyId: string, name: string): EvidenceCard => ({
  competencyId,
  name,
  weightPercent: 50,
  lead: { strength: 'medium', provenance: 'submitted' },
  items: [
    {
      id: 'i1',
      excerpt: 'In week 1 the harness measured recall.',
      date: null,
      source: 'Test source',
      highlighted: true,
      own: null,
    },
  ],
  sources: [{ key: 's1', kind: 'text', text: 'Evaluating retrieval' }],
  claimOnly: false,
  limits: ['Shows the write-up, not who did the work.'],
  claims: false,
  duplicates: [note],
});
const view = (over: Partial<DuplicateView> = {}): DuplicateView => ({
  flagId: null,
  onOpenChange: vi.fn(),
  resolution: null,
  onResolutionChange: vi.fn(),
  pending: false,
  failed: false,
  onConfirm: vi.fn(),
  ...over,
});
/** Opens every collapsed competency (AIV-P1-257), as a recruiter would. */
const openAll = () => {
  // `hidden`: an open dialog hides the page behind it from the accessibility tree.
  for (const toggle of screen.getAllByRole('button', { name: /^Show the evidence for /, hidden: true }))
    fireEvent.click(toggle);
};
const draw = (v: DuplicateView) => {
  render(
    <IntlProvider {...intl}>
      <EvidenceCards
        cards={[card('c1', 'Retrieval and evaluation'), card('c2', 'Evaluation design')]}
        notes={[]}
        resolve={v}
      />
    </IntlProvider>,
  );
  openAll();
};

describe('EvidenceCards: a flagged source cited on two competencies', () => {
  // SAFETY: mutation check: each note mounted its own Dialog with open={view.flagId === flagId} -> this test failed (2 dialogs)
  it('shows the note on both cards, and "Resolve" on either opens one dialog', async () => {
    const closed = view();
    draw(closed);
    const resolves = screen.getAllByRole('button', { name: 'Resolve' });
    expect(resolves).toHaveLength(2);
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(resolves[1] as HTMLElement);
    expect(closed.onOpenChange).toHaveBeenCalledWith(FLAG, true);

    cleanup();
    draw(view({ flagId: FLAG }));
    const [dialog, ...more] = screen.getAllByRole('dialog');
    expect(more).toHaveLength(0);
    expect(within(dialog as HTMLElement).getAllByRole('radio')).toHaveLength(3);
  });
});

// AIV-P1-783 "A declined item is remembered".
it('marks the competency the candidate cannot share evidence for, in words, and no other', () => {
  const need = { proven: 0, claimed: 3, needed: 4 };
  render(
    <IntlProvider {...intl}>
      <EvidenceCards
        cards={[card('c1', 'Retrieval'), card('c2', 'Evaluation design')]}
        notes={[]}
        needs={[
          { competencyId: 'c1', name: 'Retrieval', ...need, notShared: true },
          { competencyId: 'c2', name: 'Evaluation design', ...need },
        ]}
      />
    </IntlProvider>,
  );
  within(screen.getByRole('article', { name: 'Retrieval' })).getByText('Not shared by the candidate');
  expect(screen.getAllByText('Not shared by the candidate')).toHaveLength(1);
});

// AIV-P1-251: a CV role reads with its dates, each its own excerpt; a highlighted item marks both, a claim neither.
const role = (highlighted: boolean): EvidenceCard => ({
  ...card('c1', 'Test automation'),
  items: [
    {
      id: 'r1',
      excerpt: 'Test Automation Lead',
      date: 'Mar 2022 – Present',
      ...(highlighted && { source: 'Test source' }),
      highlighted,
      own: null,
    },
  ],
  sources: [{ key: 's1', kind: 'text', text: 'CV, page 1' }],
});
const drawRole = (highlighted: boolean) => {
  render(
    <IntlProvider {...intl}>
      <EvidenceCards cards={[role(highlighted)]} notes={[]} />
    </IntlProvider>,
  );
  openAll();
};
describe('EvidenceCards: a CV role with its dates', () => {
  // SAFETY: mutation check: `highlighted ?` -> `true ?` in `cited` (the check removed inside the opened card) -> this
  // test failed (the claim was highlighted after opening)
  it('reads "Test Automation Lead · Mar 2022 – Present" with the CV page; a claim is not highlighted', () => {
    drawRole(false);
    const row = screen.getByText(/Test Automation Lead/).closest('li');
    expect(row?.textContent).toBe('Test Automation Lead · Mar 2022 – Present');
    expect(row?.querySelectorAll('mark')).toHaveLength(0);
    expect(screen.getByText('CV, page 1')).toBeTruthy();
  });

  it('marks the role and its dates each as their own cited excerpt when the item backs the backed level', () => {
    drawRole(true);
    const marks = [
      ...(screen
        .getByText(/Test Automation Lead/)
        .closest('li')
        ?.querySelectorAll('mark') ?? []),
    ];
    expect(marks.map((mark) => mark.textContent)).toEqual([
      expect.stringContaining('Test Automation Lead'),
      expect.stringContaining('Mar 2022 – Present'),
    ]);
  });
});

// AIV-P1-257: each competency is collapsed to its name, weight and state until its name is pressed.
const uncited: EvidenceCard = {
  ...card('c3', 'API and contract testing'),
  lead: null,
  items: [],
  sources: [],
  limits: [],
  duplicates: [],
};
const fold = (target?: string, onTargetClosed?: () => void) => (
  <IntlProvider {...intl}>
    <EvidenceCards
      cards={[card('c1', 'Retrieval and evaluation'), uncited]}
      notes={[]}
      target={target}
      onTargetClosed={onTargetClosed}
    />
  </IntlProvider>
);
describe('EvidenceCards: collapsed per competency', () => {
  it('Scenario: Each competency is collapsed, showing its name, weight and state; nothing cited says so', () => {
    render(fold());
    const closed = within(screen.getByRole('article', { name: 'Retrieval and evaluation' }));
    expect(closed.getByRole('heading', { level: 3 }).textContent).toBe('Retrieval and evaluation · weight 50%');
    expect(closed.getByText('Medium')).toBeTruthy();
    expect(closed.getByText('Sent by the candidate')).toBeTruthy();
    expect(screen.queryByText(/harness measured recall/)).toBeNull();
    expect(screen.queryByRole('list', { name: 'Sources' })).toBeNull();
    expect(screen.queryByText(/^Limit:/)).toBeNull();
    const empty = within(screen.getByRole('article', { name: 'API and contract testing' }));
    expect(empty.getByText('No evidence is cited for this competency yet.')).toBeTruthy();
    // Nothing to open, so no toggle.
    expect(empty.queryByRole('button')).toBeNull();
  });

  it.each(['{Enter}', ' '])(
    'Scenario: Opening a competency with the keyboard (%j) and closing it again',
    async (key) => {
      render(fold());
      const toggle = screen.getByRole('button', { name: 'Show the evidence for Retrieval and evaluation' });
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      toggle.focus();
      await userEvent.keyboard(key);
      expect(toggle.getAttribute('aria-expanded')).toBe('true');
      expect(toggle.getAttribute('aria-label')).toBe('Hide the evidence for Retrieval and evaluation');
      expect(screen.getByText(/harness measured recall/).closest('mark')).not.toBeNull();
      expect(screen.getByRole('list', { name: 'Sources' })).toBeTruthy();
      expect(screen.getByText(/^Limit:/).parentElement?.textContent).toBe(
        'Limit: Shows the write-up, not who did the work.',
      );
      await userEvent.keyboard(key);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(screen.queryByText(/harness measured recall/)).toBeNull();
      expect(document.activeElement).toBe(toggle);
    },
  );

  it.each([
    ['a cited item', 'evidence-i1'],
    ['the competency', 'competency-c1'],
  ])('Scenario: A link to %s opens its competency, and its name still closes it', (_, target) => {
    const { rerender } = render(fold());
    expect(screen.queryByText(/harness measured recall/)).toBeNull();
    rerender(fold(target));
    const item = screen.getByText(/harness measured recall/).closest('li');
    expect(item?.id).toBe('evidence-i1');
    // Focusable, so the link can move focus to it.
    expect(item?.getAttribute('tabindex')).toBe('-1');
    fireEvent.click(screen.getByRole('button', { name: 'Hide the evidence for Retrieval and evaluation' }));
    expect(screen.queryByText(/harness measured recall/)).toBeNull();
  });

  it('closing the competency a link opened tells the page, so the same link opens it again; any other close does not', () => {
    const closed = vi.fn();
    const { rerender } = render(fold('evidence-i1', closed));
    fireEvent.click(screen.getByRole('button', { name: 'Hide the evidence for Retrieval and evaluation' }));
    expect(closed).toHaveBeenCalledTimes(1);
    // The page dropped the fragment; the same link names it again.
    rerender(fold('', closed));
    rerender(fold('evidence-i1', closed));
    expect(screen.getByText(/harness measured recall/)).toBeTruthy();
    cleanup();
    closed.mockClear();
    render(fold(undefined, closed));
    fireEvent.click(screen.getByRole('button', { name: 'Show the evidence for Retrieval and evaluation' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hide the evidence for Retrieval and evaluation' }));
    expect(closed).not.toHaveBeenCalled();
  });
});

// AIV-P1-275: a CV claim and the candidate's answer that disagrees with it are both still cited, under one label.
describe('EvidenceCards: a contradiction to check', () => {
  it('Scenario: the competency reads "Contradiction: check" and cites both sides, never "No evidence is cited"', () => {
    const disputed: EvidenceCard = {
      ...card('c4', 'End-to-end testing'),
      lead: { strength: 'supporting', provenance: 'claim' },
      items: [
        {
          id: 'cv',
          excerpt: 'Led a team of 4 engineers',
          date: null,
          source: 'Test source',
          highlighted: false,
          own: null,
        },
        {
          id: 'doc',
          excerpt: 'built by a team of 9 engineers',
          date: null,
          source: 'Test source',
          highlighted: false,
          own: null,
        },
      ],
      sources: [
        { key: 'cv', kind: 'text', text: 'CV' },
        { key: 'doc', kind: 'text', text: 'e2e-approach.docx' },
      ],
      claimOnly: true,
      limits: [],
      duplicates: [],
      contradiction: true,
    };
    render(
      <IntlProvider {...intl}>
        <EvidenceCards cards={[disputed, { ...card('c1', 'Retrieval and evaluation'), duplicates: [] }]} notes={[]} />
      </IntlProvider>,
    );
    const row = within(screen.getByRole('article', { name: 'End-to-end testing' }));
    // Icon, words and colour together, visible while the competency is closed.
    expect(row.getByText('Contradiction: check')).toBeTruthy();
    expect(row.queryByText('No evidence is cited for this competency yet.')).toBeNull();
    fireEvent.click(row.getByRole('button', { name: 'Show the evidence for End-to-end testing' }));
    expect(row.getByText('Led a team of 4 engineers')).toBeTruthy();
    expect(row.getByText('built by a team of 9 engineers')).toBeTruthy();
    expect(within(row.getByRole('list', { name: 'Sources' })).getAllByRole('listitem')).toHaveLength(2);
    // A competency with no contradiction carries no such label.
    expect(
      within(screen.getByRole('article', { name: 'Retrieval and evaluation' })).queryByText('Contradiction: check'),
    ).toBeNull();
  });
});

// AIV-P1-285: one CV sentence widens "up to" once; the other competencies still show it, saying where it counts.
describe('EvidenceCards: a CV line counted once', () => {
  it('Scenario: The line shows on API testing labelled "Same CV line as End-to-end testing: counted once"', () => {
    const api: EvidenceCard = {
      ...card('c5', 'API testing'),
      lead: { strength: 'supporting', provenance: 'claim' },
      items: [
        {
          id: 'line',
          excerpt: 'Built the end-to-end suite for the checkout flow',
          date: null,
          highlighted: false,
          own: null,
          countedFor: 'End-to-end testing',
        },
      ],
      claimOnly: true,
      limits: [],
      duplicates: [],
    };
    render(
      <IntlProvider {...intl}>
        <EvidenceCards cards={[api]} notes={[]} />
      </IntlProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show the evidence for API testing' }));
    expect(screen.getByText('Same CV line as End-to-end testing: counted once')).toBeTruthy();
    expect(screen.getByText('Built the end-to-end suite for the checkout flow')).toBeTruthy();
  });
});

// AIV-P1-473: Tarek Mansour's Round 1 "Not shown" on Payments Settlement (no claim) and on Team Leadership (claimed).
describe("EvidenceCards: an interviewer's Not shown is a finding", () => {
  const finding = {
    round: { round: 1, roundName: null },
    actor: { kind: 'member' as const, name: 'Lina Haddad' },
    note: 'Asked about settlement services; could not describe the design.',
  };
  const empty: EvidenceCard = {
    ...card('c-pay', 'Payments Settlement'),
    lead: null,
    items: [],
    sources: [],
    limits: [],
  };
  const { duplicates: _, ...plain } = card('c-lead', 'Team Leadership and Management');
  const claimed: EvidenceCard = {
    ...plain,
    lead: { strength: 'supporting', provenance: 'claim' },
    items: [
      { id: 'i-cv', excerpt: 'Led a team of 12.', date: null, source: 'Test source', highlighted: false, own: null },
    ],
    claimOnly: true,
    limits: [],
    claims: true,
  };

  it('reads "Interview finding · Not shown in Round 1" with the note, never the claim label; beside a claim it narrows "up to"', () => {
    render(
      <IntlProvider {...intl}>
        <EvidenceCards
          cards={[empty, claimed]}
          notes={[]}
          findings={
            new Map([
              ['c-pay', [finding]],
              ['c-lead', [{ ...finding, note: 'Could not name a hard call he made.' }]],
            ])
          }
          upTo={20}
        />
      </IntlProvider>,
    );
    openAll();
    const pay = screen.getByRole('article', { name: 'Payments Settlement' });
    expect(within(pay).getByText('Interview finding · Not shown in Round 1')).toBeTruthy();
    expect(within(pay).getByText('“Asked about settlement services; could not describe the design.”')).toBeTruthy();
    expect(within(pay).getByText('Lina Haddad’s note')).toBeTruthy();
    expect(within(pay).queryByText(/Claim, not yet shown in work|A claim, not inspected work/)).toBeNull();
    expect(within(pay).queryByText(/no longer counts/)).toBeNull();
    const lead = screen.getByRole('article', { name: 'Team Leadership and Management' });
    expect(
      within(lead).getByText('The Round 1 interviewer did not see this. It no longer counts towards “up to 20”.'),
    ).toBeTruthy();
  });
});

// AIV-P1-511: each competency draws the shared Score bar and each item the shared Chain.
const chained = (provenance: 'claim' | 'submitted' | 'corroborated', proven: number): EvidenceCard => ({
  ...card('c1', 'Test automation'),
  lead: { strength: provenance === 'claim' ? 'supporting' : 'strong', provenance },
  items: [
    { id: 'i1', excerpt: 'Built the checkout suite', source: 'CV, page 1', date: null, highlighted: false, own: null },
  ],
  claimOnly: proven === 0,
});
const drawChain = (provenance: 'claim' | 'submitted' | 'corroborated', proven: number, claimed: number) => {
  render(
    <IntlProvider {...intl}>
      <EvidenceCards
        cards={[chained(provenance, proven)]}
        notes={[]}
        needs={[{ competencyId: 'c1', name: 'Test automation', proven, claimed, needed: 3 }]}
      />
    </IntlProvider>,
  );
  openAll();
};
describe('EvidenceCards: Score bar and Chain', () => {
  // SAFETY: mutation check: the bar's solid level read `claimed` instead of `proven` -> this test failed (a claim-only
  // competency was named "Backed 3 of 5")
  it('a claim-only competency is backed at zero: the bar says so and shows the claim as its range', () => {
    drawChain('claim', 0, 3);
    expect(
      screen.getByRole('img', { name: 'Backed 0 of 5, claimed 3, the job needs Proficient (3 of 5)' }),
    ).toBeTruthy();
  });

  // SAFETY: mutation check: `verified={provenance === 'corroborated'}` -> `verified` always true -> this test failed
  // (a submitted item was called Verified)
  it('Verified appears only for an item a second source confirms', () => {
    drawChain('submitted', 2, 2);
    expect(screen.getByRole('list', { name: 'How this evidence got here' }).textContent).not.toContain('Verified');
    cleanup();
    drawChain('corroborated', 2, 2);
    expect(screen.getByRole('list', { name: 'How this evidence got here' }).textContent).toContain(
      'VerifiedA second, independent source agrees',
    );
  });

  it('a claim reads as a Claim with its source, and no Verified step', () => {
    drawChain('claim', 0, 3);
    const chain = screen.getByRole('list', { name: 'How this evidence got here' });
    expect(chain.textContent).toBe('ClaimIn the candidate’s own wordsSourceCV, page 1');
  });
});

// AIV-P2-116 and AIV-P2-117: what the referee said sits beside the one claim it concerns.
it.each([
  ['confirmed', 'Confirmed by a reference'],
  ['did_not_confirm', 'The referee did not confirm this'],
] as const)('a reference answer of %s reads beside its claim', (answer, line) => {
  const claimed = chained('claim', 0);
  render(
    <IntlProvider {...intl}>
      <EvidenceCards
        cards={[{ ...claimed, items: claimed.items.map((item) => ({ ...item, answers: [answer] })) }]}
        notes={[]}
        needs={[{ competencyId: 'c1', name: 'Test automation', proven: 0, claimed: 3, needed: 3 }]}
      />
    </IntlProvider>,
  );
  openAll();
  expect(screen.getByText(line).closest('li')).toBeTruthy();
});

// AIV-P1-520: one highlight, one source line; each source is shown once, and with none the fact stays plain.
const drawItem = (source: string | undefined, highlighted: boolean) => {
  render(
    <IntlProvider {...intl}>
      <EvidenceCards
        cards={[
          {
            ...chained('corroborated', 2),
            sources: [],
            items: [
              {
                id: 'i1',
                excerpt: 'Built the checkout suite',
                date: null,
                highlighted,
                own: null,
                ...(source && { source }),
              },
            ],
          },
        ]}
        notes={[]}
      />
    </IntlProvider>,
  );
  openAll();
};

describe('EvidenceCards: a source is shown once', () => {
  it('a highlighted item draws its source line once, and the Chain points to it instead of repeating it', () => {
    drawItem('Retrieval repo, CI logs', true);
    expect(screen.getAllByText('Retrieval repo, CI logs')).toHaveLength(1);
    expect(screen.getByRole('list', { name: 'How this evidence got here' }).textContent).toContain(
      'Named under the quote',
    );
  });

  // SAFETY: mutation check: `source={item.source ?? ''}` replaced by a placeholder -> this test failed (an unsourced fact was marked)
  it('an item with no source is plain text, never highlighted or chained as verified', () => {
    drawItem(undefined, true);
    expect(document.querySelector('mark')).toBeNull();
    expect(screen.getByText('Built the checkout suite')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'How this evidence got here' })).toBeNull();
  });
});
