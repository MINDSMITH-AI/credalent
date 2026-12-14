import type { FollowUpPolicy } from '@credalent/evidence';
import type { getTranslations } from '@credalent/i18n';
import { z } from 'zod';
import { citationOutput, citationText, type Citation } from './assessment';

// request_evidence (AIV-P1-235): the request as the candidate will get it. The output names no email address and no
// portal link: the link is the candidate's credential and never enters the chat (ADR-021 point 1).

type T = Awaited<ReturnType<typeof getTranslations>>;

export const requestEvidenceInput = z.strictObject({ candidateId: z.uuid(), jobId: z.uuid() });
export const requestEvidenceOutput = z.object({
  candidate: z.string(),
  // Credalent's own words: the competencies, the kind and a citation, never the candidate's claim (ADR-021 point 1).
  items: z.array(
    z.object({ competencies: z.array(z.string()), text: z.string(), citation: citationOutput.nullable() }),
  ),
  message: z.string(),
  followUp: z.string(),
  confirmationId: z.uuid().optional(),
  link: z.url(),
  summary: z.string(),
});

/** The request as the preview and the send describe it. */
type ShownRequest = {
  candidate: string;
  title: string;
  /** The open claims by competency names and source, in the request's order; never the claim's wording. */
  groups: readonly { competencies: string[]; citation: Citation | null }[];
  /** The CV links the request asks for the work behind (AIV-P1-500): a count, never an address. */
  links: number;
  listedProfile: boolean;
  confirmLogin: boolean;
  message: string;
  policy: FollowUpPolicy;
  /** The candidate's profile on the job, where the request is in Credalent. */
  link: string;
};

// Credalent's own item text: no competencies, no citation.
const own = (text: string) => ({ competencies: [], text, citation: null });

/** The preview (`sent` false): the items, the message, the follow-up and where it goes; or the request sent. */
export function requestEvidenceResult(
  t: T,
  shown: ShownRequest,
  sent = false,
): z.input<typeof requestEvidenceOutput> & { summary: string } {
  const items = [
    ...shown.groups.map(({ competencies, citation }) => ({
      competencies,
      // No stored source found: say "Claim" alone rather than name a kind Credalent cannot show (AGENTS.md 1.6).
      text: citation ? t('mcp.evidence.claim', { kind: citation.kind }) : t('mcp.evidence.claimNoSource'),
      citation,
    })),
    ...(shown.links > 0 ? [own(t('mcp.evidenceRequest.link'))] : []),
    ...(shown.listedProfile ? [own(t('mcp.evidenceRequest.listedProfile'))] : []),
    ...(shown.confirmLogin ? [own(t('mcp.evidenceRequest.login'))] : []),
  ];
  const followUp = t('evidenceRequests.followUp', { days: shown.policy.afterDays, max: shown.policy.maxCount });
  const result = { candidate: shown.candidate, items, message: shown.message, followUp, link: shown.link };
  if (sent) return { ...result, summary: t('mcp.evidenceRequest.sent', { candidate: shown.candidate }) };
  return {
    ...result,
    summary: [
      t('mcp.evidenceRequest.preview', { candidate: shown.candidate, title: shown.title }),
      ...items.map((item, i) =>
        t('mcp.evidenceRequest.item', {
          n: i + 1,
          text: [item.competencies.join(', '), item.text, item.citation && citationText(item.citation)]
            .filter(Boolean)
            .join(' · '),
        }),
      ),
      t('mcp.evidenceRequest.message', { message: shown.message }),
      followUp,
      t('mcp.evidenceRequest.to'),
    ].join('\n'),
  };
}

const QUOTE_RUN = 5;
const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** True when the message holds 5 or more consecutive words of any open claim (case and punctuation ignored). */
// shortcut: verbatim 5-word runs only; a claim under 5 words, a paraphrase or a script written without spaces passes,
// upgrade when a review or the eval set finds a leak this misses.
export function repeatsClaim(message: string, claims: readonly string[]): boolean {
  const padded = ` ${wordsOf(message).join(' ')} `;
  return claims.some((claim) => {
    const words = wordsOf(claim);
    for (let i = 0; i + QUOTE_RUN <= words.length; i++)
      if (padded.includes(` ${words.slice(i, i + QUOTE_RUN).join(' ')} `)) return true;
    return false;
  });
}
