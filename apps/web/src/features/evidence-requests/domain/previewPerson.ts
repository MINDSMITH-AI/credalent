import {
  composeMessage,
  templateAsk,
  type Addressee,
  type DraftPreview,
  type MessageText,
  type OpenOutcome,
  type PreviewPerson,
  type RequestPreviewView,
} from './request.ts';

/**
 * Who a request is for: the candidate's person id and display name, and the one competency it asks about when opened
 * from that competency (AIV-P1-455).
 */
export type Candidate = {
  candidateId: string;
  name: Addressee['name'];
  competencyId?: string;
  linkSourceId?: string;
  skillId?: string;
  /** Only the recruiter's own questions and the practical facts (AIV-P2-163). */
  questionsOnly?: true;
};

/** Several asked at once: each ready draft is shown; anyone else is left out, and the preview names them and why. */
export const readyAndSkipped = (
  outcomes: OpenOutcome[],
  candidates: Candidate[],
  toPerson: (draft: DraftPreview, name: string | null) => PreviewPerson,
): { ready: PreviewPerson[]; skipped: RequestPreviewView['skipped'] } => ({
  ready: outcomes.flatMap((o, i) => (o.status === 'ready' ? [toPerson(o.draft, candidates[i]?.name ?? null)] : [])),
  skipped: outcomes.flatMap((o, i) =>
    o.status === 'ready' ? [] : [{ name: candidates[i]?.name ?? null, outcome: o.status }],
  ),
});

/** One person's draft as the preview shows it, with its message composed for them and the job. */
export const previewPerson = (
  text: MessageText,
  list: Parameters<typeof composeMessage>[1],
  draft: DraftPreview,
  name: string | null,
  jobTitle: string,
): PreviewPerson => ({
  requestId: draft.requestId,
  name,
  message: composeMessage(text, list, { name, jobTitle }, draft),
  source: draft.saved !== null ? 'saved' : draft.drafted ? 'model' : 'template',
  competencies: draft.claims.length,
  claims: draft.claims,
  asks: draft.asks,
  links: draft.links,
  listedProfile: draft.listedProfile || null,
  confirmLogin: draft.confirmLogin,
  // As the server checks it: a saved edit may still hold the template's ask (only its greeting changed).
  templateAsk: draft.drafted ? null : templateAsk(text, jobTitle, draft.claims),
});

/** Who a waiting link request is for: only its new link is shown, so none of its items is listed. */
export const linkOnlyPerson = (requestId: string, name: string | null): PreviewPerson => ({
  requestId,
  name,
  message: '',
  source: 'saved',
  competencies: 0,
  claims: [],
  asks: [],
  links: [],
  listedProfile: null,
  confirmLogin: false,
  templateAsk: null,
});
