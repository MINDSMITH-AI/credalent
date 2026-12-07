import { describe, expect, it } from 'vitest';
import { packResultsData, resultsText, type PackResultsData, type Sender } from '../../domain/email.ts';
import { renderEmail } from './render.ts';

// AIV-P1-306: a decided pack's results in the email itself. Synthetic cast only.
const sender: Sender = {
  name: 'Ayesha Perera',
  shortName: 'Ayesha',
  email: 'ayesha.perera@example.com',
  workspace: 'Meridian Talent',
};
const ctx = {
  locale: 'en' as const,
  timeZone: 'Asia/Dubai',
  origin: 'https://credalent.example',
  synthetic: true,
  sender,
};
const report: PackResultsData = {
  title: 'Interview results: Senior AI Engineer',
  recorded: 'Decisions recorded by Ayesha Perera on 7 Dec 2026',
  people: [
    {
      name: 'Sara Al Qahtani',
      decision: 'Advance to Round 2',
      scores: ['75 of 100 backed by evidence · up to 100 if claims hold'],
      sections: [
        { title: 'Interview results', items: [{ text: 'Round 1 · 1 scorecard', source: null }] },
        {
          title: 'Strengths shown by evidence',
          items: [{ text: 'Built and ran the merchant assistant.', source: 'Source: llm-eval-harness' }],
        },
        {
          title: 'Outstanding risks',
          items: [{ text: 'The 40% cost cut rests on her word.', source: 'Claim, not yet shown in work. Source: CV' }],
        },
      ],
    },
    {
      name: 'Arjun Menon',
      decision: 'Hold',
      scores: ['60 of 100 backed by evidence · up to 70 if claims hold', '64 now · 60 when added on 1 Dec'],
      sections: [{ title: 'Interview results', items: [{ text: 'No scorecard submitted yet', source: null }] }],
    },
  ],
  closing: ['Observed: counted from inspected work.', 'Ranking orders attention. A person made every decision here.'],
};

describe('pack-results template', () => {
  it('renders the whole report as plain text, the same text "Copy report" gives, between the layout lines', async () => {
    const { subject, text } = await renderEmail('pack-results', report, ctx);
    expect(subject).toBe('Interview results: Senior AI Engineer');
    await expect(text).toMatchFileSnapshot('__snapshots__/pack-results.txt');
    expect(text.split('\n\n--\n')[0]).toBe(
      [
        'Practice data: nothing here is a real person',
        '',
        'Sent by Ayesha Perera at Meridian Talent through Credalent',
        '',
        resultsText(report),
      ].join('\n'),
    );
  });

  it('renders the same lines as HTML, in the same order, with no link but the privacy page', async () => {
    const { html } = await renderEmail('pack-results', report, ctx);
    await expect(html).toMatchFileSnapshot('__snapshots__/pack-results.html.snap');
    const body = html.slice(html.indexOf('<h1'));
    const lines = resultsText(report)
      .split('\n')
      .map((line) => line.replace(/^(- | {2})/, ''))
      .filter(Boolean);
    let at = 0;
    for (const line of lines) {
      const found = body.indexOf(line, at);
      expect(found, line).toBeGreaterThanOrEqual(at);
      at = found;
    }
    expect([...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual(['https://credalent.example/privacy']);
  });

  // SAFETY: mutation check: set an item's text through dangerouslySetInnerHTML -> this test failed (the img tag)
  it('escapes candidate and source text, so none of it becomes markup', async () => {
    const attack = '<img src=x onerror=alert(1)> <a href="https://phish.example">open</a>';
    const person = {
      name: attack,
      decision: attack,
      scores: [attack],
      sections: [{ title: attack, items: [{ text: attack, source: attack }] }],
    };
    const { html } = await renderEmail(
      'pack-results',
      { title: attack, recorded: attack, people: [person], closing: [attack] },
      ctx,
    );
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('href="https://phish.example"');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('takes named fields only: a contact detail beside them is refused', () => {
    const [sara] = report.people;
    const withEmail = { ...report, people: [{ ...sara, email: 'sara.alqahtani@example.com' }] };
    expect(packResultsData.safeParse(report).success).toBe(true);
    expect(packResultsData.safeParse(withEmail).success).toBe(false);
    expect(packResultsData.safeParse({ ...report, people: [] }).success).toBe(false);
  });
});
