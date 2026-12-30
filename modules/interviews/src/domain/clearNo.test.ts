import { describe, expect, it } from 'vitest';
import { clearNos, isClearNo, pastedTurns, storedTurns } from './clearNo.ts';
import { renderTranscript, type TranscriptLine } from './transcript.ts';

// Feature: a clear no is shown to the interviewer (AIV-P1-784, F116). Synthetic cast only.

const COMPETENCIES = [
  { id: 'retrieval', name: 'Retrieval pipelines' },
  { id: 'cost', name: 'Cost and reliability' },
];
const NAMES = ['Daniel Novak'];
const pasted = (...lines: string[]) => clearNos(pastedTurns(lines.join('\n'), NAMES), COMPETENCIES);

describe('isClearNo', () => {
  it.each([
    'No, I have never built one.',
    'No, I have not... never built one',
    'Not really, I haven’t worked on that.',
    'I have never run one in production.',
    "I haven't, no.",
    'Unfortunately I did not work on that.',
    'No, I have not.',
    'No experience with that, no.',
  ])('is one: "%s"', (reply) => expect(isClearNo(reply)).toBe(true));

  it.each([
    'No.',
    'No, but I built the reranker beside it.',
    'No problem, I built two of them.',
    'I built one, and it never went down.',
    'Now we have not one but three of them.',
    'Yes, I built it.',
    'No, I have not only built one, I have run three.',
    'No. I haven’t just built one, I ran it for two years.',
    'I have never seen it fail in three years of running it.',
    'No, that is wrong, I built it and it never went down.',
  ])('is not one: "%s"', (reply) => expect(isClearNo(reply)).toBe(false));
});

describe('clearNos', () => {
  it('quotes the reply, where it is and what was asked, beside the competency the question names', () => {
    const text = 'Lina Panel: Have you built a retrieval pipeline?\nDaniel Novak: No, I have never built one.';
    const found = clearNos(pastedTurns(text, NAMES), COMPETENCIES);
    expect([...found.keys()]).toEqual(['retrieval']);
    const no = found.get('retrieval');
    expect(no).toMatchObject({ question: 'Have you built a retrieval pipeline?', atMs: null });
    expect(text.slice(no?.excerpt.start, no?.excerpt.end)).toBe('No, I have never built one.');
  });

  it('reads a stored transcript by role, with the time, when the question runs over two lines', () => {
    const lines: TranscriptLine[] = [
      { role: 'interviewer', startMs: 1000, endMs: 2000, text: 'Let us talk about retrieval.' },
      { role: 'interviewer', startMs: 2000, endMs: 3000, text: 'Have you built one of those pipelines?' },
      { role: 'candidate', startMs: 4000, endMs: 5000, text: 'Hmm.' },
      { role: 'candidate', startMs: 5000, endMs: 6000, text: 'No, I have never built one.' },
    ];
    const { text, words } = renderTranscript(lines);
    const no = clearNos(storedTurns(lines, words), COMPETENCIES).get('retrieval');
    expect(no).toMatchObject({
      question: 'Let us talk about retrieval. Have you built one of those pipelines?',
      atMs: 5000,
    });
    expect(text.slice(no?.excerpt.start, no?.excerpt.end)).toBe('No, I have never built one.');
  });

  // SAFETY: mutation check: dropped `!reply.candidate` from clearNos -> this test failed (the interviewer's no was quoted)
  it("never quotes an interviewer's own no as the candidate's", () => {
    expect(
      pasted('Daniel Novak: Do you run a retrieval pipeline here?', 'Lina Panel: No, we have never built one.').size,
    ).toBe(0);
    expect(pasted('Lina Panel: Do we run a retrieval pipeline?', 'Rami Panel: No, we have never built one.').size).toBe(
      0,
    );
  });

  // SAFETY: mutation check: one shared name word made a label the candidate's (some, not every) -> this test failed
  it('never takes an interviewer who shares a name with the candidate for the candidate', () => {
    const text = 'Lina Panel: Do we run a retrieval pipeline?\nOmar Al Mansoori: No, we have never built one.';
    expect(clearNos(pastedTurns(text, ['Sara Al Qahtani']), COMPETENCIES).size).toBe(0);
  });

  it('reads a line with its time before the speaker, and never cuts a no from a turn that began with a yes', () => {
    expect(
      pasted(
        '[00:01:05] Lina Panel: Have you built a retrieval pipeline?',
        '[00:01:09] Daniel Novak: No, I have never built one.',
      ).get('retrieval')?.excerpt.quote,
    ).toBe('No, I have never built one.');
    expect(
      pasted(
        'Lina Panel: Have you built a retrieval pipeline?',
        'Daniel Novak: Yes, I built it.',
        'Daniel Novak: Never used a vendor one, I did not need to.',
      ).size,
    ).toBe(0);
  });

  it('leaves out a no that answers no question, or that names no competency', () => {
    expect(pasted('Lina Panel: Retrieval is next.', 'Daniel Novak: No, I have never built one.').size).toBe(0);
    expect(pasted('Lina Panel: Ever been to Oslo?', 'Daniel Novak: No, I have never been.').size).toBe(0);
    expect(pasted('Daniel Novak: No, I have never built a retrieval pipeline.').size).toBe(0);
  });

  it('goes to the competency sharing most words, and reads a prose summary as no transcript', () => {
    expect([
      ...pasted(
        'Lina Panel: Did you own the cost of the retrieval pipeline?',
        'Daniel Novak: No, I never did own it.',
      ).keys(),
    ]).toEqual(['retrieval']);
    expect(pasted('Daniel has never built a retrieval pipeline. Has he? No, he has not.').size).toBe(0);
  });
});
