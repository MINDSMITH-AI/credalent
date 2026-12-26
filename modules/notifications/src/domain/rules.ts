// The messages the app sends by itself (AIV-P2-192): a fixed set an operator may turn off or reword. Pure.
// A switch governs the in-app notification (and the "needs you" email that follows from it) and only the emails named in
// `emails`. It never touches sign-in, security, deletion, booking, decision or evidence-request emails, or anything a
// person confirmed; and it only stops something, it can never make anything send.
import { z } from 'zod';
import type { TemplateName } from './email.ts';
import type { CandidateSubject } from './candidate.ts';
import type { NotificationKind, NotificationSubject } from './inbox.ts';

export const RULE_GROUPS = ['hiring', 'candidates', 'workspace'] as const;
export type RuleGroup = (typeof RULE_GROUPS)[number];

type Rule = {
  group: RuleGroup;
  kind: NotificationKind;
  /** The member subjects, or the candidate subject, it stands for. */
  subjects?: readonly NotificationSubject[];
  candidate?: CandidateSubject;
  /** The only names an edited text may use in braces: never a person's. */
  placeholders: readonly ('count' | 'job')[];
  /** The member's own emails that stop with it. */
  emails?: readonly TemplateName[];
  locked?: true;
  /** Nothing sends it yet. */
  unbuilt?: true;
};

export const RULES = {
  proof_answered: {
    group: 'hiring',
    kind: 'needs_you',
    subjects: ['proof_answered'],
    placeholders: ['count', 'job'],
  },
  guide_to_approve: {
    group: 'hiring',
    kind: 'needs_you',
    subjects: ['guide_to_approve'],
    placeholders: ['job'],
    emails: ['rubric-approval'],
  },
  guide_approved: {
    group: 'hiring',
    kind: 'needs_you',
    subjects: ['guide_approved'],
    placeholders: ['job'],
    emails: ['rubric-approved'],
  },
  cv_received: { group: 'hiring', kind: 'good_to_know', subjects: ['cv_received'], placeholders: ['count', 'job'] },
  scorecard_due: {
    group: 'hiring',
    kind: 'needs_you',
    subjects: ['scorecard_due'],
    placeholders: ['job'],
    emails: ['scorecard-overdue'],
  },
  email_returned: {
    group: 'hiring',
    kind: 'needs_you',
    subjects: ['email_not_delivered', 'candidate_email_not_delivered'],
    placeholders: ['job'],
    // Off, a failed send would be heard of nowhere.
    locked: true,
  },
  candidate_received: {
    group: 'candidates',
    kind: 'good_to_know',
    candidate: 'received',
    placeholders: ['job'],
  },
  candidate_proof_asked: {
    group: 'candidates',
    kind: 'needs_you',
    candidate: 'proof_asked',
    placeholders: ['job'],
  },
  candidate_interview: { group: 'candidates', kind: 'needs_you', candidate: 'interview', placeholders: ['job'] },
  candidate_decision: { group: 'candidates', kind: 'good_to_know', candidate: 'news', placeholders: ['job'] },
  // Locked: an answer to someone's own request is never dropped.
  support_reply: {
    group: 'workspace',
    kind: 'needs_you',
    subjects: ['support_reply'],
    placeholders: [],
    locked: true,
  },
  support_access: {
    group: 'workspace',
    kind: 'needs_you',
    subjects: ['support_access'],
    placeholders: [],
    locked: true,
  },
  ai_limit: { group: 'workspace', kind: 'needs_you', placeholders: [], unbuilt: true },
} as const satisfies Record<string, Rule>;

export type RuleKey = keyof typeof RULES;
export const RULE_KEYS = Object.keys(RULES) as [RuleKey, ...RuleKey[]];
export const ruleAt = (key: RuleKey): Rule => RULES[key];

export const ruleOfSubject = (subject: NotificationSubject): RuleKey | null =>
  RULE_KEYS.find((key) => ruleAt(key).subjects?.includes(subject)) ?? null;
export const ruleOfCandidate = (subject: CandidateSubject): RuleKey | null =>
  RULE_KEYS.find((key) => ruleAt(key).candidate === subject) ?? null;
export const ruleOfEmail = (template: TemplateName): RuleKey | null =>
  RULE_KEYS.find((key) => ruleAt(key).emails?.includes(template)) ?? null;

export const WORDS_MAX = 160;

export type WordsProblem = 'empty' | 'tooLong' | 'placeholder';

/** Why an edited text cannot be saved, or null. Braces are only ever the rule's own placeholders. */
export function wordsProblem(rule: RuleKey, words: string): WordsProblem | null {
  const text = words.trim();
  if (!text) return 'empty';
  if (text.length > WORDS_MAX) return 'tooLong';
  const allowed: readonly string[] = ruleAt(rule).placeholders;
  // SAFETY: mutation check: allowed any name in braces -> "allows only the placeholders of the rule, within 160 letters" failed
  const rest = text.replace(/\{([a-z]+)\}/g, (match, name: string) => (allowed.includes(name) ? '' : match));
  return /[{}]/.test(rest) ? 'placeholder' : null;
}

/** The text with its placeholders filled; plain replacement, so no edit can break the page. */
export const fillWords = (words: string, values: { count?: number; job?: string }): string =>
  words.replace(/\{(count|job)\}/g, (match, name: 'count' | 'job') => String(values[name] ?? match));

export const ruleChangeSchema = z.strictObject({
  rule: z.enum(RULE_KEYS),
  enabled: z.boolean().optional(),
  words: z.string().optional(),
});

export type RuleErrorCode = 'locked' | 'unbuilt' | WordsProblem;
export class RuleError extends Error {
  readonly code: RuleErrorCode;
  constructor(code: RuleErrorCode) {
    super(code);
    this.name = 'RuleError';
    this.code = code;
  }
}
