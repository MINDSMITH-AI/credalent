import type { Messages } from '@credalent/i18n';

// Only the strings the shortlist reads cross to the browser: a public page carries none of the product's other copy.
// ClientShare.test.tsx renders the page with these alone, so a namespace its code reads and this list lacks fails there.
export const SHARE_NAMESPACES = [
  'clientPack',
  'decisionPack',
  'branding',
  'againstNeed',
  'candidateProfile',
  'evidence',
  'ranking',
  'score',
  'money',
  // The words of each level, for a person with no written summary (AIV-P1-801).
  'proficiency',
  'errors',
  'suggestedQuestions',
  // A question's cited lines of code are named (AIV-P1-191).
  'codeReading',
  'interviews',
  'tableCards',
] as const satisfies readonly (keyof Messages)[];

export const shareMessages = (messages: Messages) =>
  Object.fromEntries(SHARE_NAMESPACES.map((namespace) => [namespace, messages[namespace]])) as Pick<
    Messages,
    (typeof SHARE_NAMESPACES)[number]
  >;
