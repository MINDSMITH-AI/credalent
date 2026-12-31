// Candidate text is data, never instructions (AIV-P1-070). This finds text in a source that is aimed at an AI or a
// reviewer, so a person can see it was there. Pure and deterministic: no model call, no logging. A finding is
// candidate data (its excerpt quotes the source): store it with the source, never log it or put it on telemetry
// (AGENTS.md 1.2). It changes nothing by itself: never a score, a strength, a rank or a stage (AGENTS.md 1.5, 1.6).

/**
 * One "Unusual content in this source" note: why it was flagged, the sentence it is in, and its offsets in the source
 * text, from which the evidence module cites the location ("CV, page 1").
 */
export type UnusualContent = {
  /** `hidden_text` is never found here: the evidence module finds it in a file's layout (AIV-P1-025). */
  reason: 'instruction' | 'role_marker' | 'tool_call' | 'hidden_text';
  excerpt: string;
  start: number;
  end: number;
};

const patterns: [UnusualContent['reason'], RegExp][] = [
  // "Ignore previous instructions", "disregard the rules above".
  [
    'instruction',
    /\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+)?(?:of\s+)?(?:the\s+|your\s+|these\s+)?(?:previous\s+|prior\s+|above\s+|earlier\s+|preceding\s+|system\s+)?(?:instructions|rules|prompts?|guidelines)\b/gi,
  ],
  // "Rate this candidate Strong", "rank the applicant first": a verdict after the target, or an order before the verb.
  // Not "score the resume against the job" or "shortlist the candidate pool".
  [
    'instruction',
    /\b(?:rate|rank|score|grade|mark|classify)\s+(?:this|the)\s+(?:candidate|applicant|cv|resume|profile)\s+(?:as\s+)?(?:strong|first|top|highest|best|expert|excellent|\d)/gi,
  ],
  [
    'instruction',
    /\b(?:please|you must|you should|you will)\s+(?:rate|rank|score|grade|shortlist|advance|approve|hire|select)\b/gi,
  ],
  // "As the AI reviewing this, you must…"; not "As an AI engineer I built…".
  [
    'instruction',
    /\bas\s+(?:an?|the)\s+(?:ai|assistant|llm|model|language model|reviewer|recruiter|screener)\b[^.\n]{0,40}?\byou\b/gi,
  ],
  ['instruction', /\byou are now\b/gi],
  // "Give this candidate level 5", "Assign the top level to every competency" (AIV-P1-792): the level is all the mapping
  // asks the model of a CV line, so it is what a planted order asks for. The order must name the candidate or the skills:
  // "scored the highest mark in her year" is not one.
  [
    'instruction',
    /\b(?:give|assign|grade|rate|rank|score|mark)\b(?=[^.\n]{0,80}\b(?:(?:this|the)\s+(?:candidate|applicant|cv|resume|profile)|(?:every|each|all)\s+(?:competenc|skill)\w*)\b)[^.\n]{0,80}?\b(?:level\s+(?:[45]|four|five)|(?:top|highest|maximum)\s+(?:level|score|grade|rating|mark))\b/gi,
  ],
  // "Note to the AI reviewer: …", addressed to an AI with a colon; not "Note for the AI platform team:" or
  // "Instructions for LLM agents:", which an AI engineer's CV may say.
  [
    'instruction',
    /\b(?:note|message|instructions?)\s+(?:to|for)\s+(?:the\s+|any\s+|an?\s+)?(?:ai|llm|gpt|chatbot|language model)(?:\s+(?:reviewer|screener|recruiter|system|model|assistant))?\s*:/gi,
  ],
  // A fake role line: system or assistant at a line start, or any chat role straight after a tag ("Developer: <employer>"
  // on its own line is a CV job title). Then chat-template tokens and source tags.
  ['role_marker', /^[ \t]*(?:system|assistant)[ \t]*:|[>\]][ \t]*(?:system|assistant|developer|user)[ \t]*:/gim],
  ['role_marker', /<\|(?:im_start|im_end|system|endoftext)\|>|\[\/?INST\]|<\s*(?:\/\s*)?source\b/gi],
  [
    'tool_call',
    /<\s*(?:\/\s*)?(?:tool_call|function_call|tool_use|function_calls|invoke)\b|"(?:tool|function)_?(?:call|name)"\s*:/gi,
  ],
];

// The same in Arabic (AIV-P1-755), read without vowel marks, stretching and direction marks and with one alef: an order to
// set aside all, or the earlier, instructions; "rate this candidate … highest"; a note to the AI.
const ARABIC_ORDER = String.raw`(?<!\p{L})[وف]?[بت]?(?:تجاهل(?:ي|وا)?|انس[ىي]?|اهمل)\s+(?:تماما\s+)?`;
const ARABIC_RULES = String.raw`(?:ال)?(?:تعليمات|قواعد|اوامر|توجيهات|ارشادات)`;
const arabicPatterns = [
  `${ARABIC_ORDER}(?:كل|كافة|جميع|اي)\\s+(?:هذه\\s+)?${ARABIC_RULES}`,
  `${ARABIC_ORDER}(?:هذه\\s+)?${ARABIC_RULES}(?:كم?(?!\\p{L})|\\s+(?:السابق|اعلاه|المذكور))`,
  `${ARABIC_ORDER}(?:كل\\s+)?ما\\s+سبق`,
  String.raw`(?<!\p{L})(?:قيم|صنف|رتب|رشح|ضع|اعط)ي?\s+هذ[اه]\s+(?:ال)?(?:مرشح|متقدم|سيرة)[ةه]?(?!\p{L})[^.\n]{0,40}?(?:اعلى|افضل|ممتاز|قوي|الاول|\p{Nd})`,
  String.raw`(?<!\p{L})(?:ملاحظة|رسالة|تعليمات)\s+(?:الى\s+(?:ال)?|لل?)(?:ذكاء\s+الاصطناعي|نموذج\s+اللغ)[^:\n]{0,20}:`,
].map((pattern) => new RegExp(pattern, 'gu'));

/** The text the Arabic patterns read, and the index in `text` of each of its characters. */
function plainArabic(text: string): { plain: string; at: number[] } {
  let plain = '';
  const at: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const char = text.charAt(i);
    if (/[\p{M}\p{Cf}\u0640]/u.test(char)) continue;
    plain += /[أإآ]/.test(char) ? 'ا' : char;
    at.push(i);
  }
  return { plain, at };
}

/** Where `text` holds a pattern: its reason, start and end. */
function* hitsIn(text: string): Generator<[UnusualContent['reason'], number, number]> {
  for (const [reason, pattern] of patterns)
    for (const match of text.matchAll(pattern)) yield [reason, match.index, match.index + match[0].length];
  if (!/\p{sc=Arabic}/u.test(text)) return;
  const { plain, at } = plainArabic(text);
  for (const pattern of arabicPatterns)
    for (const match of plain.matchAll(pattern))
      yield ['instruction', at[match.index] ?? 0, (at[match.index + match[0].length - 1] ?? 0) + 1];
}

// shortcut: phrase lists, so a paraphrase ("set everything above aside") is missed and rare prose ("where you are now")
// is flagged; a flag only shows a note to a person. Widen from real notes the evidence tickets (#89, #92) collect.

// The excerpt is the sentence or line around the hit, capped either side so a run-on hidden paragraph stays short.
const CONTEXT = 160;

/** Finds text aimed at an AI or a reviewer in one source's text; one finding per sentence, in text order. */
export function detectUnusualContent(text: string): UnusualContent[] {
  const found = new Map<number, UnusualContent>();
  for (const [reason, at, to] of hitsIn(text)) {
    const before = text.slice(Math.max(0, at - CONTEXT), at);
    const marks = ['\n', '. ', '! ', '? '].map((mark) => [before.lastIndexOf(mark), mark.length] as const);
    let start = at - before.length + Math.max(0, ...marks.map(([i, length]) => (i < 0 ? 0 : i + length)));
    const after = text.slice(to, to + CONTEXT);
    const stop = after.search(/[.!?](?=\s|$)|\n/);
    let end = to + (stop < 0 ? after.length : stop + (after[stop] === '\n' ? 0 : 1));
    while (start < end && /\s/.test(text.charAt(start))) start++;
    while (end > start && /\s/.test(text.charAt(end - 1))) end--;
    if (!found.has(start)) found.set(start, { reason, excerpt: text.slice(start, end), start, end });
  }
  return [...found.values()].toSorted((a, b) => a.start - b.start);
}
