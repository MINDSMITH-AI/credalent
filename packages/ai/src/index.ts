// The only place that talks to a model (AIV-P0-027, ADR-006). Callers name a task from config.ts.
export {
  AiUnavailable,
  BudgetExceeded,
  ContentFiltered,
  createAiClient,
  memoryTokenBudget,
  recordFallback,
  MAX_CALL_SOURCE_CHARS,
  MAX_SOURCE_CHARS,
  SourceTooLong,
  UnknownAiTask,
  type AiClient,
  type TokenBudgetStore,
} from './client.ts';
export {
  cited,
  findQuote,
  InvalidCitation,
  SchemaMismatch,
  UncitedOutput,
  type Checked,
  type Citation,
  type Source,
  type SourceKind,
} from './citations.ts';
export {
  CANDIDATE_PLACEHOLDER,
  redactSources,
  CONTACT_EXTRACTION_TASKS,
  MissingIdentifiers,
  type Identifiers,
} from './identifiers.ts';
export { deploymentOf, modelOf, type EmbedTask, type GenerateTask } from './config.ts';
export { detectUnusualContent, type UnusualContent } from './untrusted.ts';
export { azureProvider, fakeProvider, providerFromEnv, type AiProvider } from './providers.ts';
export { parseCvCountingProvider, type ParseCvCounts } from './answerCounts.ts';
export {
  DRAFT_COMPETENCIES_SYSTEM,
  DRAFT_COMPETENCIES_VERSION,
  draftCompetenciesRequest,
  draftCompetenciesSchema,
} from './prompts/jobs.draftCompetencies.ts';
export {
  PROPOSE_SKILL_CATEGORIES,
  PROPOSE_SKILLS_SYSTEM,
  PROPOSE_SKILLS_VERSION,
  proposeSkillsRequest,
  proposeSkillsSchema,
} from './prompts/jobs.proposeSkills.ts';
export type { ListedCompetency, ListedSkill } from './prompts/jobs.proposeSkills.ts';
export {
  EXTRACT_LEVELS,
  EXTRACT_PERIODS,
  EXTRACT_WORK_MODES,
  extractDetailsRequest,
  extractDetailsSchema,
} from './prompts/jobs.extractDetails.ts';
export { PARSE_CV_SYSTEM, PARSE_CV_VERSION, parseCvRequest, parseCvSchema } from './prompts/evidence.parseCv.ts';
export {
  DETECT_DOMAIN_SYSTEM,
  DETECT_DOMAIN_VERSION,
  detectDomainRequest,
  detectDomainSchema,
} from './prompts/jobs.detectDomain.ts';
// The system prompt is exported so eval.test.ts checks it never repeats or overrides the shared untrusted-content rule.
export {
  MAP_TO_COMPETENCY_GUIDE_RULES,
  MAP_TO_COMPETENCY_SYSTEM,
  MAP_TO_COMPETENCY_VERSION,
  mapToCompetencyRequest,
} from './prompts/evidence.mapToCompetency.ts';
export { mapToSkillRequest, MAP_TO_SKILL_VERSION } from './prompts/evidence.mapToSkill.ts';
export type { CompetencyGuideInput } from './prompts/evidence.mapToCompetency.ts';
export {
  COMPARE_EXCERPTS_SYSTEM,
  COMPARE_EXCERPTS_VERSION,
  compareExcerptsRequest,
  flaggedPairs,
} from './prompts/evidence.compareExcerpts.ts';
export { DRAFT_REQUEST_SYSTEM, DRAFT_REQUEST_VERSION, draftRequestRequest } from './prompts/evidence.draftRequest.ts';
export { FIRST_PASS_VERSION, firstPassRequest } from './prompts/evidence.firstPass.ts';
export { EXPLAIN_RANKING_VERSION, explainRankingRequest, figuresQuoted } from './prompts/assessment.explainRanking.ts';
export {
  COMPARE_TRADEOFFS_VERSION,
  compareTradeoffsRequest,
  keptTradeoffs,
  type TradeoffGroup,
} from './prompts/assessment.compareTradeoffs.ts';
export {
  SUGGEST_QUESTIONS_SYSTEM,
  SUGGEST_QUESTIONS_VERSION,
  suggestQuestionsRequest,
  type QuestionGapInput,
} from './prompts/assessment.suggestQuestions.ts';
export { DRAFT_CALIBRATION_VERSION, draftCalibrationRequest } from './prompts/assessment.draftCalibration.ts';
export {
  competencyKey,
  SUGGEST_RUBRIC_CHANGE_SYSTEM,
  SUGGEST_RUBRIC_CHANGE_VERSION,
  suggestRubricChangeRequest,
  MAX_MOVE,
  type RubricChangeInput,
} from './prompts/assessment.suggestRubricChange.ts';
export {
  AI_POLICIES,
  GENERATE_GUIDE_SYSTEM,
  GENERATE_GUIDE_VERSION,
  generateGuideRequest,
  PROBE_START,
  type GuideGapInput,
} from './prompts/interviews.generateGuide.ts';
export {
  MAP_SUMMARY_SYSTEM,
  MAP_SUMMARY_VERSION,
  MAP_TRANSCRIPT_RULES,
  MAP_TRANSCRIPT_VERSION,
  findingsWithoutHearsay,
  mapSummaryRequest,
  type SummaryCompetencyInput,
} from './prompts/interviews.mapSummary.ts';
export { liveTaskVariantRequest, variantRules } from './prompts/interviews.liveTaskVariant.ts';
export {
  RECOMMENDATIONS,
  SUMMARISE_MEMBER_VERSION,
  summariseMemberRequest,
} from './prompts/decisions.summariseMember.ts';
export {
  ASSISTANT_ANSWER_SYSTEM,
  ASSISTANT_ANSWER_VERSION,
  ASSISTANT_REFUSALS,
  assistantAnswerRequest,
  assistantAnswerSchema,
} from './prompts/assistant.answer.ts';
export {
  CODE_PURPOSES,
  codeLines,
  readCodeRequest,
  readCodeSources,
  READ_CODE_VERSION,
  type CodePurpose,
  type CodeReadingAnswer,
  type ReadCodeInput,
} from './prompts/evidence.readCode.ts';
export { aiServiceFromEnv, fakeService, warmAiService, type AiService } from './service.ts';
export { draftWithoutProxies, isProxyLine, type GuardNote } from './proxyGuard.ts';
export { britishSpelling, oneCompetencyPerLine } from './draftTidy.ts';
export { regionsNotAboutPeople } from './regionGuard.ts';
