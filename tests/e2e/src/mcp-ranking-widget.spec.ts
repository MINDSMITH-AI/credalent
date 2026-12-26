import type { Frame, Page } from '@playwright/test';
import { expectAccessible } from './gallery.ts';
import { expect, test } from './csp.ts';

// AIV-P1-238, AIV-P1-239: the ranking widget and the candidate card in the MCP Apps host harness (/dev/mcp-widgets), which
// loads each resource in a sandboxed frame: only the frame itself needs a browser. What the widgets show and ask of the
// host is apps/web/src/features/mcp-widgets/widgets.test.tsx. Synthetic cast only.

declare global {
  interface Window {
    // The harness's host side (apps/web/src/app/dev/mcp-widgets/HarnessClient.tsx).
    mcpHost?: {
      messages: { id?: number; method?: string; params?: unknown }[];
      toolResult: (result: unknown) => void;
      setTheme: (theme: 'light' | 'dark') => void;
      answer: (id: number, result: unknown) => void;
    };
  }
}

const JOB = '0d3c1b52-7a4e-4f61-9b2a-5c8e7d6f1a20';
const ORIGIN = 'https://app.credalent.example';
const id = (rank: number) => `00000000-0000-4000-8000-${String(rank).padStart(12, '0')}`;
// AIV-P1-073: no persona's name beside a made-up score; the seeded personas' scores are what assess() computes.
const nameOf = (rank: number) => `Candidate ${rank}`;

/** One ranked candidate as get_ranking returns it: lower ranks have lower backed scores, down to 0. */
const candidate = (rank: number) => {
  const backed = Math.max(0, 80 - rank * 4);
  return {
    candidateId: id(rank),
    name: nameOf(rank),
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
        : // A claim's reason still cites its item, as get_ranking sends it (explain.ts gives a claim lead an item).
          {
            text: 'No work inspected yet. Largest claim: Retrieval and evaluation, claimed at Advanced (4 of 5). A claim counts 0.',
            claim: true,
            citation: { kind: 'CV', label: 'CV', date: '2026-11-10', link: `${ORIGIN}/x#c` },
          },
    gaps: rank > 20 ? ['Retrieval and evaluation'] : [],
    link: `${ORIGIN}/app/candidates/${id(rank)}?job=${JOB}`,
  };
};
/** An assessed card, its main state. A fixture name, not a persona (AIV-P1-073). */
const yara = {
  content: [{ type: 'text', text: 'evidence' }],
  structuredContent: {
    candidateId: id(1),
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
            citation: { kind: 'Repository', label: 'llm-eval-harness', date: '2026-11-20', link: `${ORIGIN}/x#r` },
          },
        ],
      },
    ],
    gaps: [{ competency: 'Evaluation design', nextStep: 'Request evidence' }],
    link: `${ORIGIN}/app/candidates/${id(1)}?job=${JOB}`,
    summary: 'evidence',
  },
};
/** get_ranking's CallToolResult for "Senior AI Engineer": 25 assessed, 20 a page. */
const page1 = {
  content: [{ type: 'text', text: 'ranking' }],
  structuredContent: {
    jobId: JOB,
    basis: 'observed',
    total: 25,
    candidates: Array.from({ length: 20 }, (_, i) => candidate(i + 1)),
    nextCursor: '20',
    summary: 'ranking',
  },
};
const page2 = {
  content: [{ type: 'text', text: 'ranking' }],
  structuredContent: {
    jobId: JOB,
    basis: 'observed',
    total: 25,
    candidates: Array.from({ length: 5 }, (_, i) => candidate(i + 21)),
    summary: 'ranking',
  },
};

/** Opens the harness and waits until the widget said it is initialized. */
async function openWidget(page: Page, name: 'ranking' | 'candidate' = 'ranking') {
  await page.goto(`/dev/mcp-widgets?widget=${name}&theme=light`);
  await expect
    .poll(() => page.evaluate(() => window.mcpHost?.messages.some((m) => m.method === 'ui/notifications/initialized')))
    .toBe(true);
  return page.frameLocator('iframe');
}
const deliver = (page: Page, result: unknown) => page.evaluate((r) => window.mcpHost?.toolResult(r), result);
const sent = (page: Page, method: string) =>
  page.evaluate((m) => window.mcpHost?.messages.filter((message) => message.method === m) ?? [], method);
/** Waits for the widget's get_ranking call, then answers it with the next page, as the host would. */
async function answerShowMore(page: Page) {
  await expect.poll(async () => (await sent(page, 'tools/call')).length).toBe(1);
  const [call] = await sent(page, 'tools/call');
  await page.evaluate(([callId, result]) => window.mcpHost?.answer(callId, result), [call?.id ?? 0, page2] as const);
}
const widgetFrame = (page: Page): Frame => {
  const frame = page.frames().find((f) => f !== page.mainFrame());
  if (!frame) throw new Error('No widget frame.');
  return frame;
};

/** What the frame has kept on this device. */
const NOTHING = { local: 0, session: 0, cookie: '', databases: 0 };
const stored = (page: Page) =>
  widgetFrame(page).evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    cookie: document.cookie,
    databases: (await indexedDB.databases()).length,
  }));

test('Scenario: The widget holds no secret and stores nothing', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.frame() !== page.mainFrame()) requests.push(request.url());
  });
  const widget = await openWidget(page);
  const html = await page.locator('iframe').getAttribute('srcdoc');
  expect(html).toContain('ui/initialize');
  for (const secret of [/access_token/i, /refresh_token/i, /Bearer /, /authorization/i, /@example\.com/])
    expect(html).not.toMatch(secret);
  // The frame's own policy forbids any connection, whatever the host allows.
  expect(html).toContain("connect-src 'none'");

  await deliver(page, page1);
  await widget.getByRole('button', { name: 'Show more' }).click();
  await answerShowMore(page);
  await expect(widget.getByText('25 of 25 assessed')).toBeVisible();
  await expectAccessible(page);
  await page.evaluate(() => window.mcpHost?.setTheme('dark'));
  await expect(widget.locator('html')).toHaveAttribute('data-theme', 'dark');

  // SAFETY: mutation check: the widget saved its rows to localStorage -> this test failed
  expect(await stored(page)).toEqual(NOTHING);
  // Data came only through the host's messages: the frame fetched nothing.
  expect(requests).toEqual([]);
});

// The card's own frame: the same sandbox, its own bundle; and axe on its main state in both themes (AIV-P1-547).
test('the card holds no secret, stores nothing and passes axe in light and dark', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.frame() !== page.mainFrame()) requests.push(request.url());
  });
  const card = await openWidget(page, 'candidate');
  const html = await page.locator('iframe').getAttribute('srcdoc');
  for (const secret of [/access_token/i, /refresh_token/i, /Bearer /, /@example\.com/])
    expect(html).not.toMatch(secret);
  expect(html).toContain("connect-src 'none'");
  await deliver(page, yara);
  await expect(card.getByRole('heading', { name: 'Yara Haddad' })).toBeVisible();
  await expectAccessible(page);
  await page.evaluate(() => window.mcpHost?.setTheme('dark'));
  await expect(card.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expectAccessible(page);
  expect(await stored(page)).toEqual(NOTHING);
  expect(requests).toEqual([]);
});

// AIV-P1-745. A real cross-origin page posts to the frame first. A browser cannot give the host's own window another
// origin, so the origin pin alone is proven with a message event made inside the frame, the host window as its source.
// SAFETY: mutation check: fromHost accepted any origin -> this test failed (the other origin's ranking rendered)
// SAFETY: mutation check: the envelope accepted any `jsonrpc` -> this test failed
test('The widget ignores a message from another origin or of the wrong shape, in a real browser', async ({ page }) => {
  const OTHER = 'https://other.credalent.example';
  const ranking = { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: page1 };
  const widget = await openWidget(page);
  const frame = widgetFrame(page);
  // Added after the bridge's own listener, so once this one saw a message the bridge has handled it.
  await frame.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    window.addEventListener('message', (event) => seen.push(event.origin));
  });
  const heard = (count: number) =>
    expect.poll(() => frame.evaluate(() => (window as unknown as { seen: string[] }).seen.length)).toBe(count);
  const stillLoading = async () => {
    await expect(widget.getByText('Loading from Credalent…')).toBeVisible();
    await expect(widget.getByText('Candidate 1', { exact: true })).toHaveCount(0);
  };

  await page.context().route(`${OTHER}/**`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<script>opener.frames[0].postMessage(${JSON.stringify(ranking)}, '*')</script>`,
    }),
  );
  await page.evaluate((url) => void window.open(url), `${OTHER}/`);
  await heard(1);
  await stillLoading();

  await frame.evaluate(
    ([data, origin]) =>
      window.dispatchEvent(new MessageEvent('message', { data, origin: String(origin), source: window.parent })),
    [ranking, OTHER] as const,
  );
  await heard(2);
  await stillLoading();

  await page.evaluate(
    (data) => document.querySelector('iframe')?.contentWindow?.postMessage({ ...data, jsonrpc: '1.0' }, '*'),
    ranking,
  );
  await heard(3);
  await stillLoading();

  await deliver(page, { ...page1, structuredContent: { ...page1.structuredContent, candidates: 'none' } });
  await expect(widget.getByText('Credalent could not finish this. Try again.')).toBeVisible();
  await expect(widget.getByText('Candidate 1', { exact: true })).toHaveCount(0);
});
