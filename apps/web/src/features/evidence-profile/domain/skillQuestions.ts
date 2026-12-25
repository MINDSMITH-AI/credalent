// AIV-P1-564: an interview question per skill gap, with why it is asked, cited to the gap and its evidence. Fixed
// wording (i18n) chosen by the gap's state: no model writes it and nothing here scores. Pure; type-only import.
import type { SkillGapState } from '@credalent/assessment';

export type QuestionPurpose = 'ownWork' | 'conflict' | 'anyWork' | 'sentWork' | 'level';

/** Why a gap in this state is asked about. */
export const purposeOf = (state: SkillGapState): QuestionPurpose =>
  state === 'claimed'
    ? 'ownWork'
    : state === 'contradicted'
      ? 'conflict'
      : state === 'requested' || state === 'submitted'
        ? 'sentWork'
        : state === 'supported' || state === 'verified'
          ? 'level'
          : 'anyWork';

export type SkillQuestion = {
  id: string;
  name: string;
  mandatory: boolean;
  required: number;
  state: SkillGapState;
  /** The evidence the gap came from; none when nothing on file names the skill. `quote`: admins and recruiters only. */
  citations: { key: string; source: string; limit: string; quote: string | null }[];
};
