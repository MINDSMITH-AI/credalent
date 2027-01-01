// The only place that talks to a model (AIV-P0-027, ADR-006). Callers name a task from config.ts.
export {
  AI_CALL_COUNTERS,
  AiUnavailable,
  BudgetExceeded,
  ContentFiltered,
  createAiClient,
  memoryTokenBudget,
  recordFallback,
  MAX_CALL_SOURCE_CHARS,
  MAX_SOURCE_CHARS,
  SourceTooLong,
  type AiClient,
  type AiLedger,
  type AiLedgerEntry,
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
  sourceLabel,
  type CodeExcerptRange,
} from './citations.ts';
export {
  CANDIDATE_PLACEHOLDER,
  redactSources,
  CONTACT_EXTRACTION_TASKS,
  MissingIdentifiers,
  type Identifiers,
} from './identifiers.ts';
export { deploymentOf, modelOf, type GenerateTask } from './config.ts';
export { clientAsOrganisation } from './wording.ts';
export { RELEASED_TEMPLATE_VERSIONS } from './released.ts';
export { detectUnusualContent, type UnusualContent } from './untrusted.ts';
export { azureProvider, fakeProvider, providerFromEnv, type AiProvider } from './providers.ts';
export { parseCvCountingProvider, type ParseCvCounts } from './answerCounts.ts';
export {
  DRAFT_COMPETENCIES_SYSTEM,
  DRAFT_COMPETENCIES_VERSION,
  draftCompetenciesRequest,
  draftCompetenciesSchema,
} from './prompts/jobs.draftCompetencies.ts';
export { PROPOSE_SKILL_CATEGORIES, proposeSkillsRequest, proposeSkillsSchema } from './prompts/jobs.proposeSkills.ts';
export type { ListedCompetency, ListedSkill } from './prompts/jobs.proposeSkills.ts';
export {
  EXTRACT_LEVELS,
  EXTRACT_PERIODS,
  EXTRACT_WORK_MODES,
  extractDetailsRequest,
  extractDetailsSchema,
} from './prompts/jobs.extractDetails.ts';
export { PARSE_CV_SYSTEM, PARSE_CV_VERSION, parseCvRequest, parseCvSchema } from './prompts/evidence.parseCv.ts';
export { DETECT_DOMAIN_SYSTEM, detectDomainRequest, detectDomainSchema } from './prompts/jobs.detectDomain.ts';
// The system prompt is exported so eval.test.ts checks it never repeats or overrides the shared untrusted-content rule.
export {
  MAP_TO_COMPETENCY_GUIDE_RULES,
  MAP_TO_COMPETENCY_VERSION,
  mapToCompetencyRequest,
  mapToCompetencyRequests,
} from './prompts/evidence.mapToCompetency.ts';
export { mapToSkillRequest, MAP_TO_SKILL_VERSION } from './prompts/evidence.mapToSkill.ts';
export type { CompetencyGuideInput } from './prompts/evidence.mapToCompetency.ts';
export { compareExcerptsRequest, flaggedPairs } from './prompts/evidence.compareExcerpts.ts';
export { draftInvitationRequest } from './prompts/evidence.draftInvitation.ts';
export { draftRequestRequest } from './prompts/evidence.draftRequest.ts';
export { firstPassRequest } from './prompts/evidence.firstPass.ts';
export {
  EXPLAIN_RANKING_VERSION,
  EXPLAIN_REFUSED,
  explainRankingRequest,
  figuresQuoted,
} from './prompts/assessment.explainRanking.ts';
export { compareTradeoffsRequest, keptTradeoffs, type TradeoffGroup } from './prompts/assessment.compareTradeoffs.ts';
export {
  SUGGEST_QUESTIONS_VERSION,
  suggestQuestionsRequest,
  codeExcerptSource,
  type QuestionGapInput,
} from './prompts/assessment.suggestQuestions.ts';
export { draftCalibrationRequest } from './prompts/assessment.draftCalibration.ts';
export {
  competencyKey,
  suggestRubricChangeRequest,
  MAX_MOVE,
  type RubricChangeInput,
} from './prompts/assessment.suggestRubricChange.ts';
export {
  AI_POLICIES,
  GENERATE_GUIDE_VERSION,
  generateGuideRequest,
  PROBE_START,
  type GuideGapInput,
} from './prompts/interviews.generateGuide.ts';
export {
  MAP_TRANSCRIPT_RULES,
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
