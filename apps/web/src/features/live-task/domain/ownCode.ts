import type { SuggestedQuestions } from '@credalent/assessment';
import type { CreditedCode } from '@credalent/evidence';

/** The question suggested for these lines of the candidate's own code (AIV-P1-191), or none. Pure. */
export function codeQuestion(
  file: Pick<CreditedCode, 'competencyId' | 'sourceId' | 'commitSha' | 'path' | 'startLine' | 'endLine'>,
  asked: SuggestedQuestions | null,
): string | undefined {
  if (asked?.status !== 'suggested') return undefined;
  return asked.gaps
    .find((gap) => gap.competencyId === file.competencyId)
    ?.questions.find((question) =>
      question.code?.some(
        (cited) =>
          cited.sourceId === file.sourceId &&
          cited.commitSha === file.commitSha &&
          cited.path === file.path &&
          cited.startLine <= file.endLine &&
          file.startLine <= cited.endLine,
      ),
    )?.text;
}
