// The scoring model change log (AIV-P5-073): a person's plain sentence per released scoring version. Platform data,
// never a candidate's or a workspace's, and nothing here changes a score. Pure: no I/O.

export const MODEL_SENTENCE_MAX = 240;
export const MODEL_REASON_MIN = 10;
/** `YYYY.MM`, for example 2026.11. */
export const MODEL_VERSION_FORM = /^20\d\d\.(?:0[1-9]|1[0-2])$/;

export type NewModelChange = { version: string; releasedOn: string; sentence: string; templateVersions: string[] };
export type ModelChange = NewModelChange & { id: string };

export type ModelChangeRefusal =
  | 'version_form'
  | 'version_taken'
  | 'date_required'
  | 'date_future'
  | 'sentence_required'
  | 'sentence_long'
  | 'email'
  | 'phone'
  | 'url'
  | 'prompt_unreleased'
  | 'reason_required'
  | 'unchanged'
  | 'not_found';

export class ModelChangeError extends Error {
  readonly code: ModelChangeRefusal;
  /** The refused input is the correction's reason, not the sentence. */
  readonly about: 'reason' | undefined;
  constructor(code: ModelChangeRefusal, about?: 'reason') {
    super(code);
    this.code = code;
    this.about = about;
    this.name = 'ModelChangeError';
  }
}
