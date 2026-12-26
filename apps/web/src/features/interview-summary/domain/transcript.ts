import { plainText, toMs, type Cue, type TranscriptLine } from '@credalent/interviews';
import { z } from 'zod';

// A transcript file's timed lines, read in the browser (AIV-P2-099; WebVTT by the interviews module's `vttToCues`). Pure. Speaker labels stay here: the interviewer
// picks the candidate's, and only roles leave the browser.

/**
 * A Teams `.docx` transcript export's paragraphs as cues: "Speaker  0:01:05" opens a turn and the paragraphs after it
 * are its words; each turn ends where the next starts. Paragraphs before the first turn (title, date) are dropped.
 */
export function docxParagraphsToCues(paragraphs: readonly string[]): Cue[] {
  const turns: Cue[] = [];
  for (const paragraph of paragraphs) {
    const head = /^(.+?)\s+((?:\d{1,2}:)?\d{1,2}:\d{2})$/.exec(paragraph.trim());
    if (head?.[1] && head[2]) {
      const startMs = toMs(head[2]);
      turns.push({ speaker: head[1].trim(), startMs, endMs: startMs, text: '' });
    } else if (turns.length && paragraph.trim()) {
      const turn = turns[turns.length - 1];
      if (turn) turn.text = turn.text ? `${turn.text} ${paragraph.trim()}` : paragraph.trim();
    }
  }
  return turns
    .map((turn, i) => ({ ...turn, endMs: Math.max(turn.startMs, turns[i + 1]?.startMs ?? turn.startMs) }))
    .filter((turn) => turn.text);
}

/** The text of each `<w:p>` paragraph of a `word/document.xml`. */
export const documentXmlParagraphs = (xml: string): string[] =>
  [...xml.matchAll(/<w:p[\s>][\s\S]*?<\/w:p>/g)].map((p) =>
    plainText([...p[0].matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>/g)].map((t) => t[1] ?? ' ').join('')),
  );

/** The file's speaker labels, in order of first appearance. */
export const speakersOf = (cues: readonly Cue[]) => [
  ...new Set(cues.flatMap((cue) => (cue.speaker ? [cue.speaker] : []))),
];

/**
 * The lines to store: the chosen label's lines are the candidate's, every other label's the interviewer's, and a line
 * with no speaker is unclear. No label leaves the browser.
 */
export const toTranscriptLines = (cues: readonly Cue[], candidate: string): TranscriptLine[] =>
  cues.map(({ speaker, startMs, endMs, text }) => ({
    role: speaker === null ? 'unclear' : speaker === candidate ? 'candidate' : 'interviewer',
    startMs,
    endMs,
    text,
  }));

/** The cues as the "Speaker: words" text the summary box takes (AIV-P2-097). */
export const cuesToText = (cues: readonly Cue[]) =>
  cues.map((cue) => (cue.speaker ? `${cue.speaker}: ${cue.text}` : cue.text)).join('\n');

// What the browser sends, checked again in the interviews module (AGENTS.md 3.7); here only kept from being unbounded.
export const keepInput = z.strictObject({ interviewId: z.uuid(), lines: z.array(z.unknown()).max(2000) });
