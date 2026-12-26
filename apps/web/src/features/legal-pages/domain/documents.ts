// The public notices (AIV-P1-492): which sections each one has, in order; the words live in messages `legal.<doc>.<section>`.
// shortcut: the pilot text is drafted for the owner's approval and is not legal advice; launch-grade notices arrive with
// AIV-P5-011 (#195). The connector section (AIV-P1-241, ADR-021 points 1 and 7) was approved by the owner on 26 Dec 2026,
// without ADR-021 point 7's vendor-plans line.
export const legalDocs = {
  privacy: ['collect', 'why', 'where', 'ai', 'connector', 'who', 'keep', 'rights', 'processors'],
  terms: ['pilot', 'accounts', 'content', 'decisions', 'availability', 'changes'],
  contact: ['general', 'data'],
} as const;

/** The connector section's list (ADR-021), under its body. */
export const connectorItems = ['shared', 'never', 'cv', 'processors', 'deletion'] as const;

export type LegalDoc = keyof typeof legalDocs;

export const isLegalDoc = (value: string): value is LegalDoc => Object.hasOwn(legalDocs, value);

/** When the notices last changed; shown on every page as "Last updated". */
export const legalUpdated = '2026-12-26';
