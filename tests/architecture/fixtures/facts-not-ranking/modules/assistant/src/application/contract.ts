import type { EvidenceContract } from '@credalent/evidence';

export const read = (evidence: EvidenceContract) => evidence.getQuestionAnswers;
