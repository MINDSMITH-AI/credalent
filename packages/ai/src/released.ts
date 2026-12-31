import { templateVersionOf } from './client.ts';

// AIV-P5-073: every prompt version the code can send today, for the model change log's picker. released.test.ts fails
// when a prompt file names a version that is missing here. The live task helper is left out: it scores nothing and only
// the files the architecture test names may name it (AIV-P2-056).
const PROMPT_VERSIONS = [
  'assessment.compareTradeoffs@1',
  'assessment.draftCalibration@2',
  'assessment.explainRanking@8',
  'assessment.suggestQuestions@9',
  'assessment.suggestRubricChange@2',
  'assistant.answer@7',
  'decisions.summariseMember@11',
  'evidence.compareExcerpts@2',
  'evidence.draftInvitation@1',
  'evidence.draftRequest@4',
  'evidence.firstPass@2',
  'evidence.mapToCompetency@9',
  'evidence.mapToSkill@1',
  'evidence.parseCv@8',
  'evidence.readCode@1',
  'interviews.generateGuide@3',
  'interviews.liveTaskVariant@1',
  'interviews.mapSummary@6',
  'interviews.mapSummary@8',
  'jobs.detectDomain@3',
  'jobs.draftCompetencies@16',
  'jobs.draftCompetencies@17',
  'jobs.draftCompetencies@18',
  'jobs.draftCompetencies@19',
  'jobs.extractDetails@2',
  'jobs.proposeSkills@2',
];

export const RELEASED_TEMPLATE_VERSIONS: readonly string[] = PROMPT_VERSIONS.map(templateVersionOf);
