// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { errorKey, includedByDefault, type SummaryPanel, type SummaryProposal } from '../domain/summary.ts';
import { MeetingSummary, type MeetingSummaryView } from './MeetingSummary.tsx';

// AIV-P1-115, AIV-P2-097: the "Meeting summary" panel in every state. Synthetic cast only (Daniel Novak, Lina Panel).
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const QUOTE = 'walked through the 200-question evaluation set he built';
const LOWERS =
  'Lowers the evidence. Tick it only if the summary says this was not shown. Its note must say what was asked and what was missing.';
const RETRIEVAL: SummaryProposal = {
  competencyId: 'c-retrieval',
  name: 'Retrieval and evaluation',
  finding: 'clearly_shown',
  excerpt: QUOTE,
  atMs: null,
  note: null,
  question: null,
};
const COST: SummaryProposal = {
  competencyId: 'c-cost',
  name: 'Cost and reliability',
  finding: 'not_mentioned',
  excerpt: null,
  atMs: null,
  note: null,
  question: null,
};
const panelOf = (
  status: NonNullable<SummaryPanel['summary']>['status'] | null,
  proposals: SummaryProposal[] = [RETRIEVAL, COST],
  more: Partial<NonNullable<SummaryPanel['summary']>> = {},
): SummaryPanel => ({
  interviewId: 'i-1',
  canRateAi: false,
  teams: null,
  summary: status && { summaryId: 's-1', status, unusual: false, proposals, notPlanned: [], rated: [], ...more },
});

function show(panel: SummaryPanel, more: Partial<MeetingSummaryView> = {}) {
  const rated = more.rated ?? new Set<string>();
  const view: MeetingSummaryView = {
    panel,
    text: '',
    error: null,
    busy: false,
    included: includedByDefault(panel.summary?.proposals ?? [], rated),
    rated,
    onText: vi.fn(),
    onFile: vi.fn(),
    speakers: [],
    candidate: null,
    kept: false,
    onCandidate: vi.fn(),
    onKeep: vi.fn(),
    onAnalyse: vi.fn(),
    onFetch: vi.fn(),
    onSpeaker: vi.fn(),
    onAnalyseTranscript: vi.fn(),
    onInclude: vi.fn(),
    onFill: vi.fn(async () => undefined),
    onDecline: vi.fn(),
    ...more,
  };
  render(
    <IntlProvider {...intl}>
      <MeetingSummary view={view} />
    </IntlProvider>,
  );
  return view;
}

const withTeams = (over: Partial<NonNullable<SummaryPanel['teams']>> = {}): SummaryPanel => ({
  ...panelOf(null),
  teams: { status: null, lines: 0, speakers: [], ...over },
});

describe('the Teams transcript (AIV-P2-100)', () => {
  it('is offered above the upload, and nothing of it where there is none to fetch', async () => {
    const view = show(withTeams());
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Get the Teams transcript' }));
    await userEvent.keyboard('{Enter}');
    expect(view.onFetch).toHaveBeenCalledOnce();
    cleanup();
    show(panelOf(null));
    expect(screen.queryByRole('button', { name: 'Get the Teams transcript' })).toBeNull();
  });

  it('Scenario: The transcript arrives after the call: its line count, and its analysis on request', async () => {
    const view = show(withTeams({ status: 'received', lines: 312 }));
    expect(screen.getByText('Teams transcript received · 312 lines')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Get the Teams transcript' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Analyse the transcript' }));
    expect(view.onAnalyseTranscript).toHaveBeenCalledOnce();
  });

  it('asks who the candidate is by their words when Teams did not say', async () => {
    const says = 'I built a labelled set of two hundred questions, then measured every change against it.';
    const speakers = [
      { speaker: 1, says: 'How did you evaluate retrieval?' },
      { speaker: 2, says },
    ];
    const view = show(withTeams({ status: 'received', lines: 3, speakers }));
    const analyse = screen.getByRole('button', { name: 'Analyse the transcript' });
    expect((analyse as HTMLButtonElement).disabled).toBe(true);
    const group = screen.getByRole('radiogroup', { name: 'Who is the candidate in this transcript?' });
    await userEvent.click(within(group).getByRole('radio', { name: `Speaker 2: “${says.slice(0, 80)}…”` }));
    await userEvent.click(analyse);
    expect(view.onSpeaker).toHaveBeenCalledWith(2);
  });

  it.each([
    ['no_consent', 'The candidate has not agreed to transcription. Notes only.'],
    ['not_allowed', 'Allow Teams transcripts in Settings to fetch them, or upload the file.'],
    ['no_transcript', 'Teams has no transcript for this meeting. Was transcription turned on?'],
    ['access_removed', 'Teams access was removed by your Microsoft 365 admin.'],
    ['not_shared', 'Teams cannot share this meeting’s transcript with Credalent. Upload the file instead.'],
    ['expired', 'This meeting is too old for Teams to share its transcript. Upload the file instead.'],
    [
      'too_long',
      'This transcript is longer than Credalent keeps: 2,000 lines or 60,000 characters. Upload the part that matters instead.',
    ],
    ['failed', 'The transcript could not be fetched. Try again, or upload the file.'],
  ] as const)('Scenario Outline: Failures say what to do: %s, and it can be asked for again', (status, message) => {
    show(withTeams({ status }));
    expect(screen.getByText(message)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Get the Teams transcript' })).toBeTruthy();
  });

  it('while it is fetched there is no second request', () => {
    show(withTeams({ status: 'waiting' }));
    expect(screen.getByText('Fetching the transcript from Teams…')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Get the Teams transcript' })).toBeNull();
  });
});

describe('the summary box', () => {
  it('has the upload, the count, the note on what is removed, and "Analyse summary"', async () => {
    const view = show(panelOf(null), { text: 'Daniel walked through the set.' });
    expect(screen.getByRole('heading', { level: 2, name: 'Meeting summary' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Upload transcript (.txt, .vtt or .docx)' })).toBeTruthy();
    expect(screen.getByText('30 of 60,000 characters')).toBeTruthy();
    expect(screen.getByText('Names, emails and phone numbers are removed before Credalent reads it.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Analyse summary' }));
    expect(view.onAnalyse).toHaveBeenCalledOnce();
  });

  it('a chosen transcript file goes to the controller, which reads it in the browser', async () => {
    const view = show(panelOf(null));
    const file = new File(['WEBVTT'], 'call.vtt', { type: 'text/vtt' });
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.accept).toBe(
      '.txt,.vtt,.docx,text/plain,text/vtt,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    await userEvent.upload(input, file);
    expect(view.onFile).toHaveBeenCalledWith(file);
  });

  // AIV-P2-099: the speaker step.
  it('asks which speaker is the candidate, and keeps the transcript only once one is chosen', async () => {
    const view = show(panelOf(null), { speakers: ['Speaker 1', 'Speaker 2'] });
    const group = screen.getByRole('radiogroup', { name: 'Who is the candidate in this transcript?' });
    expect(group).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Keep and analyse the transcript' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    await userEvent.click(screen.getByRole('radio', { name: 'Speaker 2' }));
    expect(view.onCandidate).toHaveBeenCalledWith('Speaker 2');
  });

  it('with the candidate chosen, "Keep and analyse the transcript" keeps it, and says so once kept', async () => {
    const view = show(panelOf(null), { speakers: ['Speaker 1', 'Speaker 2'], candidate: 'Speaker 2' });
    await userEvent.click(screen.getByRole('button', { name: 'Keep and analyse the transcript' }));
    expect(view.onKeep).toHaveBeenCalledOnce();
  });

  it('a kept transcript says it is deleted after 30 days; no consent says notes only', () => {
    show(panelOf(null), { kept: true, error: 'no_transcription_consent' });
    expect(screen.getByText('Transcript kept by speaker. It is deleted after 30 days.')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('The candidate has not agreed to transcription. Notes only.');
  });

  it.each([
    ['summary_empty', 'Paste the meeting summary or upload a transcript first.'],
    ['summary_too_long', 'Shorten the summary to 60,000 characters or fewer.'],
  ] as const)('says why nothing was analysed: %s', (error, message) => {
    show(panelOf(null), { error });
    expect(screen.getByRole('alert').textContent).toBe(message);
  });

  it.each([
    ['analysing', 'Analysing the summary…'],
    ['waiting', 'Waiting for tomorrow’s AI allowance. Your summary is saved.'],
  ] as const)('while %s it says so and offers no second box', (status, message) => {
    show(panelOf(status, []));
    expect(screen.getAllByRole('status').map((region) => region.textContent)).toContain(message);
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('a summary the content filter refused says why and what to do, and can be pasted again (AIV-P1-136)', () => {
    show(panelOf('refused', []));
    expect(
      screen.getByText('The summary could not be analysed: the AI declined to read it. Rate on the scorecard instead.'),
    ).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Summary or transcript of the interview' })).toBeTruthy();
  });

  it('a summary that could not be analysed says so and can be pasted again', () => {
    show(panelOf('failed', []));
    expect(
      screen.getByText('The summary could not be analysed. The scorecard can still be rated by hand.'),
    ).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Summary or transcript of the interview' })).toBeTruthy();
  });
});

describe('Scenario: Analysing a summary proposes ratings to fill the scorecard with', () => {
  it('shows the rating with its excerpt highlighted and one primary button', () => {
    show(panelOf('proposed'));
    const card = screen.getByRole('region', { name: 'Fill the scorecard from the summary' });
    expect(within(card).getByText('Retrieval and evaluation: Clearly shown')).toBeTruthy();
    expect(card.querySelector('mark')?.textContent).toBe(`cited evidence ${QUOTE}`);
    expect(within(card).getByRole('button', { name: 'Fill the scorecard' })).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Decline' })).toBeTruthy();
    expect((within(card).getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
  });

  it('Scenario: what the summary does not cover stays a gap, with nothing to tick', () => {
    show(panelOf('proposed'));
    expect(screen.getByText('Cost and reliability: not covered in the summary · stays a gap')).toBeTruthy();
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
  });

  // SAFETY: mutation check: removed the card’s Escape capture -> this test failed (onDecline was called)
  it('only "Fill the scorecard" fills and only "Decline" declines; Escape anywhere in the card declines nothing', async () => {
    const view = show(panelOf('proposed'));
    screen.getByRole('button', { name: 'Fill the scorecard' }).focus();
    await userEvent.keyboard('{Escape}');
    screen.getByRole('button', { name: 'Decline' }).focus();
    await userEvent.keyboard('{Escape}');
    expect(view.onDecline).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Fill the scorecard' }));
    expect(view.onFill).toHaveBeenCalledOnce();
  });

  // SAFETY: mutation check: the web `includedByDefault` ignored `rated` -> this test failed (the rated one started ticked)
  it('a competency I already rated says so and starts unticked, with nothing to fill', () => {
    show(panelOf('proposed', [RETRIEVAL]), { rated: new Set(['c-retrieval']) });
    const include = screen.getByRole('checkbox') as HTMLInputElement;
    expect(include.checked).toBe(false);
    expect(document.getElementById(include.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Already rated on the scorecard. Ticking it replaces that rating and note, which only the interviewer or an admin may do.',
    );
    expect((screen.getByRole('button', { name: 'Fill the scorecard' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('No competency is ticked. The scorecard stays as it is.')).toBeTruthy();
  });

  // SAFETY: mutation check: the web `includedByDefault` ticked every covered finding (the module’s rule bypassed) ->
  // this test failed (the downgrade started ticked)
  it('Scenario: A downgrade from a summary is off until I tick it: unticked, with the note', () => {
    const lowering: SummaryProposal = {
      ...RETRIEVAL,
      finding: 'not_shown',
      excerpt: 'could not explain how the 200-question set was graded',
    };
    show(panelOf('proposed', [lowering, COST]));
    expect(screen.getByText('Retrieval and evaluation: Not shown')).toBeTruthy();
    const include = screen.getByRole('checkbox') as HTMLInputElement;
    expect(include.checked).toBe(false);
    // The note is the checkbox’s description, so a screen reader reads it with the box.
    expect(include.getAttribute('aria-describedby')).toBe('summary-note-c-retrieval');
    expect(document.getElementById('summary-note-c-retrieval')?.textContent).toBe(LOWERS);
  });

  it('a raising proposal is ticked, with no note; unusual content is noted', () => {
    show(panelOf('proposed', [RETRIEVAL], { unusual: true }));
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByText(/Lowers the evidence/)).toBeNull();
    expect(screen.getByRole('checkbox').getAttribute('aria-describedby')).toBeNull();
    expect(screen.getByText('Unusual content in this summary')).toBeTruthy();
  });
});

describe('after a decision', () => {
  it('filled: says to check the scorecard and submit it, and offers the box again', () => {
    show(panelOf('filled', []));
    expect(screen.getByText('The scorecard is filled from the summary. Check each rating and note.')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Summary or transcript of the interview' })).toBeTruthy();
  });

  it('declined: nothing changed', () => {
    show(panelOf('declined', []));
    expect(screen.getByText('Declined.')).toBeTruthy();
  });
});

describe('the panel domain', () => {
  it('ticks by default each covered competency not yet rated, unless it lowers the evidence', () => {
    const partly = { ...RETRIEVAL, competencyId: 'c-partly', finding: 'partly_shown' as const };
    const lowering = { ...RETRIEVAL, competencyId: 'c-low', finding: 'not_shown' as const };
    const rated = { ...RETRIEVAL, competencyId: 'c-rated' };
    expect(includedByDefault([RETRIEVAL, COST, partly, lowering, rated], new Set(['c-rated']))).toEqual([
      'c-retrieval',
      'c-partly',
    ]);
  });

  it('gives a refusal it has no words for the general message', () => {
    expect([errorKey('summary_pending'), errorKey('proposal_not_found')]).toEqual(['summary_pending', 'failed']);
  });
});

// AIV-P2-101 part B: a stored transcript’s proposals.
describe('proposals from a stored transcript', () => {
  it('quote the line with its time, and say why a led or unclear finding fills nothing', () => {
    show(
      panelOf('proposed', [
        { ...RETRIEVAL, atMs: 857_000 },
        { ...COST, note: 'led_by_interviewer' },
        { ...COST, competencyId: 'c-python', name: 'Python service engineering', note: 'unclear' },
      ]),
    );
    expect(screen.getByText('14:17 ·', { exact: false })).toBeTruthy();
    // AIV-P1-787, F120: both quotation marks sit on the quote's own line, before the source line.
    const line = screen.getByText('14:17 ·', { exact: false }).closest('p');
    expect(line?.textContent).toMatch(/“[^”]+”[^“”]+$/);
    expect(line?.querySelector('mark')?.previousSibling?.textContent).toBe('“');
    expect(screen.getByText('Cost and reliability: Answer led by the interviewer · not counted')).toBeTruthy();
    expect(screen.getByText('Python service engineering: Unclear in the transcript')).toBeTruthy();
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
  });
});

describe('Scenario: A clear no is shown to the interviewer (AIV-P1-784)', () => {
  it('quotes it with its question and no tick box, and names the competencies the round does not plan', async () => {
    const view = show(
      panelOf(
        'proposed',
        [
          RETRIEVAL,
          {
            ...COST,
            note: 'said_no',
            excerpt: 'No, I have never owned one.',
            question: 'Did you own the cost dashboards?',
          },
        ],
        { notPlanned: ['Python service engineering', 'Working with product'] },
      ),
    );
    expect(screen.getByText('Cost and reliability: the candidate said no')).toBeTruthy();
    expect(screen.getByText('Asked: “Did you own the cost dashboards?”')).toBeTruthy();
    expect(screen.getByText('No, I have never owned one.')).toBeTruthy();
    expect(screen.queryByText(/Cost and reliability: not covered/)).toBeNull();
    // SAFETY: mutation check: removed the said_no branch from Proposal -> this test failed ("not covered", no quote)
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    expect(view.included).toEqual(['c-retrieval']);
    expect(
      screen.getByText(
        'Not looked at, because this round does not plan them: Python service engineering, Working with product.',
      ),
    ).toBeTruthy();
    expect((await axe.run(document.body, { rules: { region: { enabled: false } } })).violations).toEqual([]);
  });
});
