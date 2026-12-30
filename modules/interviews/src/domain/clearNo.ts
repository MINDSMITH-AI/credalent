// A candidate's own clear "no" in a transcript (AIV-P1-784, F116). The model gives no finding for a reply that only
// disagrees, so "No, I have never built one" read as "not covered". Pure: quoted for a person, never rated.
import type { TranscriptLine } from './transcript.ts';

/** One line of a transcript: who said it (null when not known), and where its words are in the text the summary keeps. */
export type Turn = { speaker: string | null; candidate: boolean; text: string; start: number; atMs: number | null };

/** A "no" to quote beside a competency: the question it answers, and the line itself. */
export type ClearNo = {
  question: string;
  excerpt: { quote: string; start: number; end: number };
  atMs: number | null;
};

const QUESTION_MAX = 300;

/** The stored lines as turns; `words` are their spans in `renderTranscript`'s text. */
export const storedTurns = (lines: readonly TranscriptLine[], words: readonly { start: number }[]): Turn[] =>
  lines.map(({ role, text, startMs }, i) => ({
    speaker: role === 'unclear' ? null : role === 'candidate' ? 'candidate' : 'interviewer',
    candidate: role === 'candidate',
    text,
    start: words[i]?.start ?? 0,
    atMs: startMs,
  }));

/**
 * A pasted transcript's "Speaker: words" lines, with or without a time before them, as turns. Only a label that says
 * "candidate" or is made of the candidate's names is theirs, so an interviewer's own "No, we never have" is never
 * quoted as an answer.
 */
// SAFETY: every word of the label must be the candidate's: people share an "Al" or a first name.
export function pastedTurns(text: string, candidateNames: readonly string[]): Turn[] {
  const names = candidateNames.flatMap((name) => tokens(name));
  return [...text.matchAll(/^[ \t]*(?:\[?\d[\d:.]*\]?[ \t]+)?([^:\n]{1,60}):[ \t]*(\S.*)$/gm)].map((match) => {
    const [whole, speaker = '', words = ''] = match;
    const said = tokens(speaker);
    return {
      speaker,
      candidate: said.includes('candidate') || (said.length > 0 && said.every((word) => names.includes(word))),
      text: words,
      start: match.index + whole.length - words.length,
      atMs: null,
    };
  });
}

// shortcut: English only. A reply counts when it opens with the "no" and says the candidate has not done the work ("never
// built", "have not", "didn't use"), from a list of verbs, so "never seen it fail" and "not only built" do not. A bare
// "No.", a verb off the list, or a speaker's name on a line of its own is missed and stays "not covered". Widen it, or
// have the model report it, when interviewers show one it misses.
const OPENS = /^\W*(?:no|nope|never|not really|unfortunately|i(?:['’]ve|\s+have)?\s+(?:never|not)|i\s+haven['’]?t)\b/i;
const DENIES =
  /\b(?:never|have\s+not|haven['’]?t|did\s+not|didn['’]?t)(?=\W*(?:no\W*)?$|\W+(?!only\b|just\b)(?:\w+\W+){0,2}?(?:buil[dt]|us(?:e|ed)|work(?:ed)?|do(?:ne)?|writ(?:e|ten)|run|set\s+up|led|lead|manag(?:e|ed)|design(?:ed)?|made|make|own(?:ed)?|touch(?:ed)?|tr(?:y|ied)|ship(?:ped)?|deploy(?:ed)?|handled?|implement(?:ed)?|creat(?:e|ed)|test(?:ed)?)\b)|\bno\s+experience\b/i;

/** Whether a reply is a clear no: "No, I have never built one", not "No, but I built the reranker" or "No problem". */
export const isClearNo = (reply: string) => OPENS.test(reply) && DENIES.test(reply);

// Said before the no in the same turn, these leave it a no: "Hmm.", never "Yes, I built it."
const isFiller = (text: string) => text.trim().split(/\s+/).length < 4 && !/^\W*(?:yes|yeah|yep|i)\b/i.test(text);

// Words that name no subject by themselves.
const COMMON = new Set(
  'a an and as at by for from in of on or the to with work working skill skills experience knowledge ability'.split(
    ' ',
  ),
);
/** A text's words, lower case, a plural read as its singular: "Retrieval pipelines" is `retrieval`, `pipeline`. */
const tokens = (text: string) =>
  (text.toLowerCase().match(/[\p{L}\p{N}+#]{2,}/gu) ?? [])
    .filter((word) => !COMMON.has(word))
    .map((word) => (word.length > 3 ? word.replace(/s$/, '') : word));

/**
 * The first clear no for each competency its question, or the reply, names: the one sharing most words with the
 * competency's name (all of them on a tie). A "no" that names no competency is left out: it cannot be placed.
 */
// SAFETY: it proposes no finding and no rating; the question is kept with the quote, so the interviewer sees what the
// candidate said no to and decides (AGENTS.md 1.5, 1.6).
export function clearNos(
  turns: readonly Turn[],
  competencies: readonly { id: string; name: string }[],
): Map<string, ClearNo> {
  const found = new Map<string, ClearNo>();
  turns.forEach((reply, i) => {
    if (!reply.candidate || !isClearNo(reply.text)) return;
    // What was asked: the other speaker's lines just before the candidate's turn, which may run over several lines.
    const before = turns.slice(0, i);
    const end = before.findLastIndex((turn) => !turn.candidate) + 1;
    const asker = before[end - 1]?.speaker;
    const from = before.slice(0, end).findLastIndex((turn) => turn.speaker !== asker) + 1;
    if (!before.slice(end).every((turn) => isFiller(turn.text))) return;
    const question = before
      .slice(from, end)
      .map((turn) => turn.text)
      .join(' ');
    if (!asker || !question.includes('?')) return;
    const said = new Set(tokens(`${question} ${reply.text}`));
    const shared = competencies.map(({ id, name }) => ({ id, n: tokens(name).filter((w) => said.has(w)).length }));
    const most = Math.max(...shared.map((c) => c.n));
    for (const { id, n } of shared)
      if (n > 0 && n === most && !found.has(id))
        found.set(id, {
          question: question.slice(-QUESTION_MAX),
          excerpt: { quote: reply.text, start: reply.start, end: reply.start + reply.text.length },
          atMs: reply.atMs,
        });
  });
  return found;
}
