// The public notices (AIV-P1-492): which sections each one has, in order; the words live in messages `legal.<doc>.<section>`.
// shortcut: the pilot text is drafted for the owner's approval and is not legal advice; launch-grade notices arrive with
// AIV-P5-011 (#195). AIV-P1-241 (#903) adds the connector section to the privacy notice.
export const legalDocs = {
  privacy: ['collect', 'why', 'where', 'ai', 'who', 'keep', 'rights', 'processors'],
  terms: ['pilot', 'accounts', 'content', 'decisions', 'availability', 'changes'],
  contact: ['general', 'data'],
} as const;

export type LegalDoc = keyof typeof legalDocs;

export const isLegalDoc = (value: string): value is LegalDoc => Object.hasOwn(legalDocs, value);

/** When the notices last changed; shown on every page as "Last updated". */
export const legalUpdated = '2026-12-14';
