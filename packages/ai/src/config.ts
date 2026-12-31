// The one place a task picks its model (AIV-P0-027, ADR-006). Modules name a task; they never name a deployment.
// Deployments live on the Azure AI resource the client is created with. Dev's is in UAE North, gpt-main on Global
// Standard (ADR-011); the pilot's must infer in region. A model goes here only once it is deployable in UAE North
// (gpt-light: not confirmed yet, so it is used only where `AI_LIGHT_DEPLOYMENT=on` says it exists).

// Prices are list prices in USD micros per million tokens, for the telemetry's cost estimate only (not billing).
// `cachedInputPerMillion` is the price of the input tokens the provider read from its prompt cache.
// shortcut: hand-copied list prices, November 2026 (gpt-light and the cached prices December 2026); recheck when a
// deployment or its model changes
export const deployments = {
  'gpt-main': {
    model: 'gpt-4.1-mini',
    inputPerMillion: 400_000,
    cachedInputPerMillion: 100_000,
    outputPerMillion: 1_600_000,
  },
  // Short drafts that feed no score (AIV-P1-791): non-prod only, and only while the switch is on (routedDeployment).
  'gpt-light': {
    model: 'gpt-4.1-nano',
    inputPerMillion: 100_000,
    cachedInputPerMillion: 25_000,
    outputPerMillion: 400_000,
  },
  'embedding-main': { model: 'text-embedding-3-large', inputPerMillion: 130_000, outputPerMillion: 0 },
  // The eval judge only (infra/modules/ai.bicep): gpt-4.1 on non-prod (on gpt-4.1-mini it missed 4 of 16 judge cases).
  // shortcut: the pilot's runs gpt-4.1-mini under this name, so its model and cost estimate here read about 5x high there;
  // move the pilot to gpt-4.1 when UAE North offers it on regional Standard.
  'gpt-judge': {
    model: 'gpt-4.1',
    inputPerMillion: 2_000_000,
    cachedInputPerMillion: 500_000,
    outputPerMillion: 8_000_000,
  },
} as const;

export type Deployment = keyof typeof deployments;

/** One call's tokens; `cachedInputTokens` is the part of `inputTokens` read from the prompt cache, when reported. */
export type Usage = { inputTokens: number; outputTokens: number; cachedInputTokens?: number | undefined };

/** One call's list-price cost estimate in USD micros (an estimate, never billing); the telemetry and the eval results share it. */
export const costMicros = (deployment: Deployment, { inputTokens, outputTokens, cachedInputTokens = 0 }: Usage) => {
  const price = deployments[deployment];
  const cachedPrice = 'cachedInputPerMillion' in price ? price.cachedInputPerMillion : price.inputPerMillion;
  return Math.round(
    ((inputTokens - cachedInputTokens) * price.inputPerMillion +
      cachedInputTokens * cachedPrice +
      outputTokens * price.outputPerMillion) /
      1_000_000,
  );
};

type TaskSettings = {
  deployment: Deployment;
  /** Runs on gpt-light where that deployment exists (routedDeployment). */
  light?: true;
  timeoutMs: number;
  maxOutputTokens?: number;
  temperature?: number;
  /** Served by the Python AI service (ADR-015) on its deployment, spending at most this many tokens per attempt. */
  service?: { tokenCap: number };
};

// A task that feeds a score is never `light`: one job and rubric version is scored by one model (ADR-006).
export const generateTasks = {
  // Temperature 0: a redraft of an unchanged description gives the same competencies (AIV-P1-485).
  'jobs.draftCompetencies': { deployment: 'gpt-main', timeoutMs: 60_000, maxOutputTokens: 4_000, temperature: 0 },
  // A short answer: one domain and at most three regions, each with a quote.
  'jobs.detectDomain': { deployment: 'gpt-main', light: true, timeoutMs: 30_000, maxOutputTokens: 600, temperature: 0 },
  // Four short cited facts from one description (AIV-P1-670).
  'jobs.extractDetails': {
    deployment: 'gpt-main',
    light: true,
    timeoutMs: 30_000,
    maxOutputTokens: 2_000,
    temperature: 0,
  },
  // A group of skills for each of up to 14 competencies: cited matches and proposals, a few suggestions each (AIV-P1-558, AIV-P1-696).
  'jobs.proposeSkills': { deployment: 'gpt-main', timeoutMs: 60_000, maxOutputTokens: 4_000, temperature: 0 },
  // Up to 40 cited links and 3 checks for one candidate's sources (AIV-P1-027).
  'evidence.mapToSkill': { deployment: 'gpt-main', timeoutMs: 60_000, maxOutputTokens: 8000, temperature: 0 },
  'evidence.mapToCompetency': { deployment: 'gpt-main', timeoutMs: 60_000, maxOutputTokens: 6_000, temperature: 0 },
  // A CV's statements, skills and roles, each with a quote: long, and as repeatable as the model allows (AIV-P1-025).
  'evidence.parseCv': { deployment: 'gpt-main', timeoutMs: 90_000, maxOutputTokens: 8_000, temperature: 0 },
  // The unsettled pairs of one candidate and job in one call, each flag two short quotes (AIV-P1-078).
  'evidence.compareExcerpts': { deployment: 'gpt-main', timeoutMs: 60_000, maxOutputTokens: 3_000, temperature: 0 },
  // One short cited phrase per item of one evidence request, and a few words on what to share (AIV-P1-038).
  'evidence.draftRequest': {
    deployment: 'gpt-main',
    light: true,
    timeoutMs: 30_000,
    maxOutputTokens: 600,
    temperature: 0,
  },
  // At most two short cited phrases naming work a person showed, for one job invitation (AIV-P2-157).
  'evidence.draftInvitation': {
    deployment: 'gpt-main',
    light: true,
    timeoutMs: 30_000,
    maxOutputTokens: 400,
    temperature: 0,
  },
  // One cited line of at most 20 words on what a new application's must-haves rest on, in the worker (AIV-P1-020).
  'evidence.firstPass': {
    deployment: 'gpt-main',
    light: true,
    timeoutMs: 30_000,
    maxOutputTokens: 400,
    temperature: 0,
  },
  // Three short statements on a ranking, each citing the facts or an excerpt (AIV-P1-033).
  'assessment.explainRanking': { deployment: 'gpt-main', timeoutMs: 45_000, maxOutputTokens: 1_200, temperature: 0 },
  // Two or three short questions with two notes for each of at most four evidence gaps (AIV-P1-113).
  'assessment.suggestQuestions': {
    deployment: 'gpt-main',
    timeoutMs: 60_000,
    // AIV-P1-191: up to 12 questions, each with its quote and up to two code citations.
    maxOutputTokens: 4_000,
    temperature: 0.2,
  },
  // One cited view and a one-line reason for one of a calibration's six candidates, six calls at once (AIV-P2-142).
  'assessment.draftCalibration': { deployment: 'gpt-main', timeoutMs: 45_000, maxOutputTokens: 600, temperature: 0 },
  // At most one weight change, of two or three competencies, citing the calibration reasons it rests on (AIV-P2-072).
  'assessment.suggestRubricChange': {
    deployment: 'gpt-main',
    timeoutMs: 45_000,
    maxOutputTokens: 800,
    temperature: 0,
  },
  // One to three short statements for each of at most ten compared candidates, each with a quote (AIV-P1-047).
  'assessment.compareTradeoffs': { deployment: 'gpt-main', timeoutMs: 60_000, maxOutputTokens: 3_000, temperature: 0 },
  // Up to three gaps an interview tests, each with a description, two or three questions and a live task (AIV-P2-003).
  'interviews.generateGuide': {
    deployment: 'gpt-main',
    timeoutMs: 90_000,
    maxOutputTokens: 4_000,
    temperature: 0.2,
  },
  // One short finding with a quote for each competency an interview tested (AIV-P1-115), as repeatable as the model allows.
  'interviews.mapSummary': { deployment: 'gpt-main', timeoutMs: 60_000, maxOutputTokens: 1_500, temperature: 0 },
  // One live task rewritten on its surface for one candidate, citing the original and its evidence (AIV-P2-056); warm, so
  // "Make another" gives another.
  'interviews.liveTaskVariant': { deployment: 'gpt-main', timeoutMs: 45_000, maxOutputTokens: 800, temperature: 0.7 },
  // At most six short cited statements on one pack member, in the worker when the member joins (AIV-P2-011).
  'decisions.summariseMember': { deployment: 'gpt-main', timeoutMs: 45_000, maxOutputTokens: 1_500, temperature: 0 },
  // A recruiter's question answered from the page's sources (AIV-P2-068), through the Python AI service.
  'assistant.answer': {
    deployment: 'gpt-main',
    timeoutMs: 60_000,
    maxOutputTokens: 2_000,
    temperature: 0,
    service: { tokenCap: 30_000 },
  },
  // One competency read against up to four of the candidate's own files (AIV-P1-194), through the Python AI service.
  'evidence.readCode': {
    deployment: 'gpt-main',
    timeoutMs: 60_000,
    maxOutputTokens: 1_500,
    temperature: 0,
    service: { tokenCap: 80_000 },
  },
  // The eval harness's LLM judge (AIV-P0-029), as repeatable as the model allows, on a stronger model than the one it
  // grades (AIV-P1-075). From evals.judge@5 it writes one check per item, each quoting its source, before the verdict:
  // room for ten items, so a long output is judged, not cut off into a SchemaMismatch.
  'evals.judge': { deployment: 'gpt-judge', timeoutMs: 60_000, maxOutputTokens: 1_500, temperature: 0 },
} as const satisfies Record<string, TaskSettings>;

/**
 * The candidate's AI helper on an AI-allowed live task (AIV-P2-056): ADR-006 point 4's one named exception, a reply with
 * no citations. Not a GenerateTask, so `generateStructured` cannot run it: only the client's `assistLiveTask` does.
 */
export const liveTaskAssist = {
  task: 'interviews.liveTaskAssist',
  deployment: 'gpt-main',
  timeoutMs: 30_000,
  maxOutputTokens: 600,
  temperature: 0.2,
} as const satisfies TaskSettings & { task: string };

export const embedTasks = {
  // Indexing and searching search.chunk (AIV-P0-030): one task, so a query and its documents share a model.
  'search.embed': { deployment: 'embedding-main', timeoutMs: 15_000 },
} as const satisfies Record<string, TaskSettings>;

export type GenerateTask = keyof typeof generateTasks;

/** The deployment a task runs on; `light`: this process has the gpt-light deployment (`AI_LIGHT_DEPLOYMENT=on`, AIV-P1-791). */
export const routedDeployment = (task: GenerateTask, light: boolean): Deployment =>
  light && 'light' in generateTasks[task] ? 'gpt-light' : generateTasks[task].deployment;

/** A task whose deployment never depends on the switch: only these may be recorded by `modelOf` and `deploymentOf`. */
type FixedTask = {
  [K in GenerateTask]: (typeof generateTasks)[K] extends { light: true } ? never : K;
}[GenerateTask];
/** The model behind a task's deployment, stored with what the task produced (AIV-P1-027). */
export const modelOf = (task: FixedTask): string => deployments[generateTasks[task].deployment].model;
/** The deployment a task runs on, which AI feedback records beside the prompt version (AIV-P1-126). */
export const deploymentOf = (task: FixedTask): Deployment => generateTasks[task].deployment;
export type EmbedTask = keyof typeof embedTasks;

/** Attempts per call: the first plus two retries on 429, 5xx or a timeout. */
export const maxAttempts = 3;

/** Consecutive failed attempts on one deployment that open its circuit, and how long it stays open. */
export const circuitBreaker = { failures: 5, openMs: 30_000 };
