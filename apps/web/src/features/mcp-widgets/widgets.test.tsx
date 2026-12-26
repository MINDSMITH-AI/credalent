// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CandidateCard } from './components/CandidateCard.tsx';
import { RankingWidget } from './components/RankingWidget.tsx';
import { useCandidateController } from './hooks/useCandidateController.ts';
import { useRankingController } from './hooks/useRankingController.ts';

// AIV-P1-238, AIV-P1-239: each widget with its controller and the real bridge, the test playing the host as ChatGPT and
// Claude do. The sandboxed frame (no storage, no network) is tests/e2e/src/mcp-ranking-widget.spec.ts. Synthetic only.

const HOST = 'https://host.example';
const ORIGIN = 'https://app.credalent.example';
const JOB = '0d3c1b52-7a4e-4f61-9b2a-5c8e7d6f1a20';
type Sent = { id?: number; method?: string; params?: unknown };
let posts: Sent[];
let intl: Awaited<ReturnType<typeof intlConfig>>;

beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => {
  posts = [];
  vi.spyOn(window, 'postMessage').mockImplementation(((message: Sent) => {
    posts.push(message);
  }) as never);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const says = (data: object) =>
  act(async () => {
    window.dispatchEvent(
      new MessageEvent('message', { data: { jsonrpc: '2.0', ...data }, origin: HOST, source: window }),
    );
  });
const deliver = (result: object) => says({ method: 'ui/notifications/tool-result', params: result });
const sent = (method: string) => posts.filter((message) => message.method === method);
const axeClean = async (element: Element) =>
  expect((await axe.run(element, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);

async function open(widget: React.ReactNode) {
  const view = render(<IntlProvider {...intl}>{widget}</IntlProvider>);
  await says({ id: 1, result: { hostContext: { theme: 'light' } } });
  await waitFor(() => expect(sent('ui/notifications/initialized')).toHaveLength(1));
  return view;
}

function Candidate() {
  const c = useCandidateController();
  return <CandidateCard {...c} onRequestEvidence={c.requestEvidence} onOpen={c.open} />;
}
function Ranking() {
  const r = useRankingController();
  return <RankingWidget {...r} onShowMore={r.showMore} onOpen={r.open} />;
}

const YARA = '00000000-0000-4000-8000-000000000001';
const PROFILE = `${ORIGIN}/app/candidates/${YARA}?job=${JOB}`;
const cite = (kind: string, label: string, anchor: string) => ({
  kind,
  label,
  date: '2026-11-20',
  link: `${PROFILE}#evidence-item-${anchor}`,
});
/** A get_candidate_evidence result, as the tool returns it. A fixture name, not a persona (AIV-P1-073). */
const yara = {
  structuredContent: {
    candidateId: YARA,
    jobId: JOB,
    name: 'Yara Haddad',
    state: 'assessed',
    basis: 'observed',
    score: { backed: 36, upTo: 64, basis: 'observed', text: '36 of 100 backed by evidence · up to 64 if claims hold' },
    competencies: [
      {
        name: 'Evaluation design',
        proven: 3,
        upTo: 4,
        needed: 4,
        text: 'Backed 3 of 5. Up to 4 if claims hold. The job needs 4: 1 short.',
        limits: ['Authorship unverified.'],
        evidence: [
          {
            provenance: 'Sent by the candidate',
            strength: 'Strong',
            provenanceKind: 'submitted',
            strengthKind: 'strong',
            counts: 'backed',
            text: 'Repository · llm-eval-harness · Strong · Sent by the candidate',
            citation: cite('Repository', 'llm-eval-harness', 'repo'),
          },
          {
            provenance: 'Claim, not yet shown in work',
            strength: 'Claim only',
            provenanceKind: 'claim',
            strengthKind: 'claim',
            counts: 'claimed',
            text: 'CV claim · nothing to inspect · counts zero',
            citation: cite('CV', 'CV', 'cv'),
          },
        ],
      },
      {
        name: 'LLM systems',
        proven: 0,
        upTo: 3,
        needed: 3,
        text: 'Backed 0 of 5. Up to 3 if claims hold. The job needs 3: 3 short.',
        limits: [],
        evidence: [
          {
            provenance: 'Sources disagree',
            strength: 'Supporting',
            provenanceKind: 'contradictory',
            strengthKind: 'supporting',
            counts: 'nothing',
            text: 'Shipped product · Merchant assistant · Supporting · Sources disagree',
            citation: cite('Shipped product', 'Merchant assistant', 'disagree'),
          },
        ],
      },
    ],
    gaps: [
      { competency: 'Evaluation design', nextStep: 'Request evidence' },
      { competency: 'LLM systems', nextStep: 'Request evidence' },
    ],
    link: PROFILE,
    summary: 'evidence',
  },
};
const CONFIRMATION = '5b0c2a0e-1d2f-4e3a-8b4c-6d7e8f9a0b1c';
const CONFIRM = `${ORIGIN}/app/connector/confirm/${CONFIRMATION}`;
const PREVIEWED = `Request evidence from Yara Haddad. Nothing is sent until you confirm it in Credalent: ${CONFIRM}`;
const preview = {
  content: [{ type: 'text', text: PREVIEWED }],
  structuredContent: {
    candidate: 'Yara Haddad',
    items: [{ competencies: ['LLM systems'], text: 'CV claim · nothing to inspect · counts zero', citation: null }],
    message: 'Hi Yara, could you share the evaluation set you described?',
    followUp: 'Follow up automatically after 2 days, at most twice',
    link: PROFILE,
    summary: PREVIEWED,
    confirmationId: CONFIRMATION,
  },
};

describe('the candidate card', () => {
  it('Scenario: The card shows scores, provenance, strength and gaps', async () => {
    const { container } = await open(<Candidate />);
    await deliver(yara);
    expect(screen.getByRole('heading', { name: 'Yara Haddad' })).toBeTruthy();
    expect(screen.getByRole('img', { name: '36 of 100 backed by evidence · up to 64 if claims hold' })).toBeTruthy();
    expect(screen.getByText('Observed')).toBeTruthy();
    const evaluation = screen.getByRole('heading', { name: 'Evaluation design' }).closest('li') as HTMLElement;
    expect(evaluation.textContent).toContain('Backed 3 of 5. Up to 4 if claims hold. The job needs 4: 1 short.');
    expect(evaluation.textContent).toContain('What it does not show: Authorship unverified.');
    // A CV claim with nothing to inspect is labelled; references are plain text, never under the highlighter.
    for (const word of ['Strong', 'Sent by the candidate', 'Claim only', 'Counts zero'])
      expect(within(evaluation).getByText(word)).toBeTruthy();
    expect(container.querySelector('mark')).toBeNull();
    expect(screen.getByText('Sources disagree')).toBeTruthy();
    const gaps = screen.getByRole('region', { name: 'Gaps to close' });
    expect(
      within(gaps)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['GapEvaluation design', 'GapLLM systems']);
    expect(within(gaps).getAllByRole('listitem')[0]?.querySelectorAll('svg')).toHaveLength(1);
    expect(gaps.textContent).toContain('Thin evidence is a gap to close, not a reason to reject.');
    await axeClean(container);
    // Citations are references with deep links the host opens.
    await userEvent.click(
      screen.getByRole('link', { name: 'Open Repository · llm-eval-harness · 2026-11-20 in Credalent' }),
    );
    await userEvent.click(screen.getByRole('link', { name: 'Open the profile in Credalent' }));
    expect(sent('ui/open-link').map((m) => m.params)).toEqual([
      { url: `${PROFILE}#evidence-item-repo` },
      { url: PROFILE },
    ]);
  });

  it('Scenario: Request evidence goes through the preview tool', async () => {
    await open(<Candidate />);
    await deliver(yara);
    await userEvent.click(screen.getByRole('button', { name: 'Request evidence' }));
    // SAFETY: mutation check: the card passed a confirmationId on its call -> "Request evidence goes through the preview tool" failed
    expect(sent('tools/call').map((m) => m.params)).toEqual([
      { name: 'request_evidence', arguments: { candidateId: YARA, jobId: JOB } },
    ]);
    await says({ id: sent('tools/call')[0]?.id, result: preview });
    // The preview shows in the card, and a person sends it in Credalent, never from the chat (ADR-021 point 3c).
    expect(screen.getByText('Preview: evidence request')).toBeTruthy();
    expect(screen.getByText('Send it from Credalent, where you can check the message first.')).toBeTruthy();
    await userEvent.click(screen.getByRole('link', { name: 'Open the request in Credalent' }));
    expect(sent('ui/open-link').map((m) => m.params)).toEqual([{ url: CONFIRM }]);
    // SAFETY: mutation check: the card handed the preview to the model (ui/update-model-context) -> "Request evidence goes through the preview tool" failed
    // Only the browser gets the page's address; no tool call and no message to the model holds the id.
    expect(JSON.stringify(posts).split(CONFIRMATION)).toHaveLength(2);
    // Only the one preview call: the card itself never confirms.
    expect(sent('tools/call')).toHaveLength(1);
  });

  it('a refused request shows why, and no preview', async () => {
    await open(<Candidate />);
    await deliver(yara);
    await userEvent.click(screen.getByRole('button', { name: 'Request evidence' }));
    const why = `Yara Haddad already has a request sent for this job. Open it in Credalent: ${PROFILE}`;
    await says({ id: sent('tools/call')[0]?.id, result: { isError: true, content: [{ type: 'text', text: why }] } });
    expect(screen.getByText(why)).toBeTruthy();
    expect(screen.queryByText('Preview: evidence request')).toBeNull();
  });
});

/** One ranked candidate as get_ranking returns it: lower ranks have lower backed scores, down to 0. */
const candidate = (rank: number) => {
  const backed = Math.max(0, 80 - rank * 4);
  const id = `00000000-0000-4000-8000-${String(rank).padStart(12, '0')}`;
  return {
    candidateId: id,
    name: `Candidate ${rank}`,
    rank,
    score: {
      backed,
      upTo: backed + 12,
      basis: 'observed',
      text: `${backed} of 100 backed by evidence · up to ${backed + 12} if claims hold`,
    },
    reason:
      rank % 2 === 1
        ? {
            text: 'Backed: LLM systems in production at level 4',
            claim: false,
            citation: { kind: 'Repository', label: 'rag-service', date: '2026-11-12', link: `${ORIGIN}/x#e` },
          }
        : {
            text: 'No work inspected yet. A claim counts 0.',
            claim: true,
            citation: { kind: 'CV', label: 'CV', date: '2026-11-10', link: `${ORIGIN}/x#c` },
          },
    gaps: rank > 20 ? ['Retrieval and evaluation'] : [],
    link: `${ORIGIN}/app/candidates/${id}?job=${JOB}`,
  };
};
/** get_ranking's result: 25 assessed, 20 a page. */
const page = (from: number, count: number, nextCursor?: string) => ({
  structuredContent: {
    jobId: JOB,
    basis: 'observed',
    total: 25,
    candidates: Array.from({ length: count }, (_, i) => candidate(from + i)),
    ...(nextCursor && { nextCursor }),
    summary: 'ranking',
  },
});
const rows = () => within(screen.getByRole('list', { name: 'Ranked candidates' })).getAllByRole('listitem');
const linkTo = (rank: number) => screen.getByRole('link', { name: `Open in Credalent: Candidate ${rank}` });

describe('the ranking widget', () => {
  it('Scenario: The widget shows the ranking with scores, bases and sources', async () => {
    const { container } = await open(<Ranking />);
    await deliver(page(1, 20, '20'));
    expect(rows()).toHaveLength(20);
    expect(screen.getByText('20 of 25 assessed')).toBeTruthy();
    expect(screen.getByText('Observed')).toBeTruthy();
    const [first, second] = rows();
    expect(first?.textContent).toContain('1Candidate 1');
    expect(
      within(first as HTMLElement).getByRole('img', {
        name: '76 of 100 backed by evidence · up to 88 if claims hold',
      }),
    ).toBeTruthy();
    expect(first?.textContent).toContain('Backed: LLM systems in production at level 4');
    expect(first?.textContent).toContain('Cited: Repository · rag-service · 2026-11-12');
    // A claim's source reads as a plain reference, never as backing (AGENTS.md 1.6, DESIGN.md).
    expect(second?.textContent).toContain('A claim counts 0. Cited: CV · CV · 2026-11-10');
    // SAFETY: mutation check: the reason line put under a <mark> -> "shows the ranking with scores, bases and sources" failed
    expect(container.querySelector('mark')).toBeNull();
    for (let rank = 1; rank <= 20; rank++) expect(linkTo(rank).getAttribute('href')).toBe(candidate(rank).link);
    await userEvent.click(linkTo(1));
    expect(sent('ui/open-link').map((m) => m.params)).toEqual([{ url: candidate(1).link }]);
    await axeClean(container);
  });

  it('Scenario: Show more keeps lower-ranked candidates in view, and moves focus once', async () => {
    await open(<Ranking />);
    await deliver(page(1, 20, '20'));
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(sent('tools/call').map((m) => m.params)).toEqual([
      { name: 'get_ranking', arguments: { jobId: JOB, cursor: '20' } },
    ]);
    await says({ id: sent('tools/call')[0]?.id, result: page(21, 5) });
    expect(rows()).toHaveLength(25);
    expect(screen.getByText('25 of 25 assessed')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
    expect(document.activeElement).toBe(linkTo(21));
    // The keyboard user tabs on, the host changes theme, and focus stays where they put it.
    await userEvent.tab();
    await says({ method: 'ui/notifications/host-context-changed', params: { theme: 'dark' } });
    expect(document.documentElement.dataset['theme']).toBe('dark');
    // SAFETY: mutation check: the link's ref focused it on every render (no onFocused) -> "Show more ... moves focus once" failed
    expect(document.activeElement).toBe(linkTo(22));
    expect(rows().at(-1)?.textContent).toContain('Missing evidence: Retrieval and evaluation');
  });

  it('Scenario: Empty and not-yet-available', async () => {
    await open(<Ranking />);
    await deliver({
      structuredContent: { jobId: JOB, basis: 'not_yet_available', total: 0, candidates: [], summary: 'none' },
    });
    expect(screen.getByText('No one is assessed yet.')).toBeTruthy();
    expect(screen.getByText('Not yet available')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });
});

// AIV-P1-532, AIV-P1-547: never a blank or misleading frame.
describe.each([
  ['the ranking widget', Ranking],
  ['the candidate evidence card', Candidate],
])('%s: loading, refusal and error', (_name, Widget) => {
  it.each([
    ['refused for access', 'You do not have access to this. Ask your workspace admin.', 'refused'],
    ['with an error', 'Credalent could not finish this. Try again.', 'error'],
  ])('says it is loading, then what a tool result %s means, with no candidate', async (_case, message, kind) => {
    const { container } = await open(<Widget />);
    expect(screen.getByRole('status').textContent).toBe('Loading from Credalent…');
    await axeClean(container);
    const said = kind === 'refused' ? message : 'ChatGPT and Claude are off for Meridian Talent.';
    await deliver({ content: [{ type: 'text', text: said }], isError: true });
    // SAFETY: mutation check: the widget rendered nothing for a refusal -> the "refused for access" cases failed
    expect(screen.getByRole('alert').textContent).toBe(message);
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
    await axeClean(container);
  });
});
