import { SpanKind } from '@opentelemetry/api';
import type { LogRecordProcessor, SdkLogRecord } from '@opentelemetry/sdk-logs';
import type { ReadableSpan, SpanProcessor } from '@opentelemetry/sdk-trace-base';

// Candidate personal data never leaves the process (AGENTS.md 1.2): every span, span event and log record passes
// through `redact` before an exporter sees it. Allowlist first: a key not listed below exports as "[redacted]".

export const REDACTED = '[redacted]';

// Keys the instrumentations and Credalent's own code emit without personal data. An entry ending in "." is a prefix.
const ALLOWED = [
  // OpenTelemetry semantic conventions (HTTP, URL, server, Next.js, Azure SDK, messaging, database metadata).
  'http.',
  'url.',
  'server.',
  'network.protocol.',
  'network.transport',
  'user_agent.',
  'next.',
  'otel.',
  'rpc.',
  'az.',
  'messaging.',
  'peer.service',
  'db.system',
  'db.operation',
  'db.namespace',
  'error.type',
  'exception.type',
  'exception.stacktrace',
  'exception.escaped',
  // The distro's own marker that standard metrics were counted; redacted, the backend would count requests twice.
  '_MS.',
  // pino's own fields, and the fields Credalent logs: message templates, areas, codes, error types.
  'level',
  'time',
  'pid',
  'hostname',
  'msg',
  'area',
  'code',
  // An Event Grid delivery's own opaque event id (AIV-P1-416).
  'event.id',
  'outbox.failures',
  // How long a relay failure streak lasted, logged once when it ends (AIV-P1-261): a duration, never a value.
  'outbox.failing_ms',
  'outbox.schema',
  'err.type',
  'err.stack',
  // The sign-in token's authentication method names (pwd, otp, mfa) and policy value, logged when no second factor shows (AIV-P1-396).
  'auth.amr',
  'auth.acr',
  // The age in seconds of a tenant token's `auth_time` at sign-in (AIV-P1-772), from apps/web auth.ts only.
  'auth.auth_time_age',
  // Which payment a person must look at in Stripe (AIV-P4-029): Stripe's own opaque ids, never an account, email or
  // amount. Not named `_id`, which keeps hex only: Stripe's start with a word (`evt_…`).
  'stripe.event',
  'stripe.subscription',
  // Per-call AI telemetry (packages/ai): exact keys, so nothing else under these prefixes passes (AIV-P0-027).
  'credalent.ai.operation',
  'credalent.ai.task',
  'credalent.ai.deployment',
  'credalent.ai.attempts',
  'credalent.ai.cost_usd_micros',
  // The prompt template's id and version, pattern-checked by the client (`jobs.draftCompetencies@1+citations@2+untrusted@1`); not
  // named prompt_*, which the personal-data words redact (AIV-P0-028).
  'credalent.ai.template_version',
  // Statements an extraction or mapping answer lost because their quote is not in their source (AIV-P1-156): a count.
  'credalent.ai.citation_failures',
  // Drafted competencies and suggestions the proxy guard discarded (AIV-P1-152): a count, never a name or a quote.
  'credalent.ai.proxies_dropped',
  // Drafted competencies the same-line check joined into one (AIV-P1-485): a count, never a name or a quote.
  'credalent.ai.same_line_merged',
  // Drafted items dropped for resting only on a request for a protected trait (AIV-P1-773): a count, never a name or a quote.
  'credalent.ai.traits_dropped',
  // Meeting-summary findings dropped for resting on hearsay that names no work (AIV-P1-153): a count, never a quote.
  'credalent.ai.hearsay_dropped',
  // Which schema rules a rejected answer broke (AIV-P1-082): `path:code` pairs, pattern-checked by packages/ai
  // citations.ts `schemaRules`; trusted only because of that check.
  'credalent.ai.schema_rules',
  // How alike two evidence sources' fingerprints are, 0..1, logged with their ids when a flag is raised (AIV-P1-071).
  'credalent.evidence.similarity',
  // "Unusual content in this source" notes found on one CV parse (AIV-P1-025): a count, never the notes.
  'credalent.evidence.unusual_count',
  // The bytes of HTML one link read fetched (AIV-P1-470): a number, never the page.
  'credalent.evidence.link_bytes',
  // A GitHub profile expansion's end (AIV-P1-112): the repositories queued and the outcome word, never a name or a login.
  'credalent.evidence.profile_queued',
  'credalent.evidence.profile_outcome',
  // How many of the candidate's own files one repository read chose, and how many the caps skipped (AIV-P1-193): counts,
  // never a path.
  'credalent.evidence.files_read',
  'credalent.evidence.files_skipped',
  // Evidence mapping counts per run (AIV-P1-027): numbers only, so guard failures show in telemetry.
  'credalent.evidence.links',
  'credalent.evidence.gaps',
  'credalent.evidence.uncited_changes',
  // Links the citation contract dropped from the run's answer (AIV-P1-156): a count, never the quote.
  'credalent.evidence.uncited_links',
  // Contradictions the numeric pre-check found in the run (AIV-P1-029).
  'credalent.evidence.contradictions',
  // Pairs sent to the AI comparison, flagged by it, and left uncompared by a rejected answer (AIV-P1-078).
  'credalent.evidence.compared.sent',
  'credalent.evidence.compared.flagged',
  'credalent.evidence.compared.rejected',
  'credalent.evidence.discarded.unknown_competency',
  'credalent.evidence.discarded.unknown_source',
  // CV links the model rated above Supporting, stored at Supporting as claims (AIV-P1-467): a count.
  'credalent.evidence.capped.claim_above_supporting',
  'credalent.evidence.discarded.no_evidence_grade',
  // Links of a repository with no commit matched to the candidate (AIV-P1-459): a count.
  'credalent.evidence.discarded.unmatched_authorship',
  // Sources whose links a mapping run reused, unchanged since the last run (AIV-P1-260): a count.
  'credalent.evidence.sources_reused',
  // A catalogue eval run's end (AIV-P2-048): the version, tokens and failed case count; never a golden case.
  'credalent.catalogue.version',
  'credalent.catalogue.eval_tokens',
  'credalent.catalogue.eval_failed_cases',
  // Enqueue to handler start of one worker message, in ms (AIV-P1-125): a number, never a payload value.
  'credalent.worker.lag_ms',
  // How many applicants a job's Candidates tab listed (AIV-P1-086): a count, never a name.
  'credalent.intake.applications',
  // How many people one confirmed choice moved to interview (AIV-P1-114): a count, never a name.
  'credalent.intake.chosen',
  // How many of them the job's ranking listed as assessed (AIV-P1-034): a count, never a score.
  'credalent.assessment.ranked',
  // How many entries an exported job audit trail held (AIV-P2-133): a count, never an entry.
  'credalent.audit.exported',
  // How many rows an exported job ranking held (AIV-P1-209): a count, never a name or a score.
  'credalent.ranking.exported',
  // How many jobs and people a top-bar search found (AIV-P1-049): counts, never the query or a name.
  'credalent.search.jobs',
  'credalent.search.candidates',
  // And how many evidence items, -1 when evidence search was unavailable (AIV-P1-162); never the query or an excerpt.
  'credalent.search.evidence',
  // How many items one EvidenceRecorded.v1 indexed for search (AIV-P1-162): a count, never the text.
  'credalent.evidence.indexed',
  // The one-off search orphan clean-up's two counts (AIV-P1-575).
  'credalent.search.orphan_workspaces',
  'credalent.search.orphan_vectors',
  // The mapping re-map sweep's counts (AIV-P1-744).
  'credalent.evidence.remap_workspaces',
  'credalent.evidence.remap_requested',
  'credalent.evidence.remap_failed',
  'credalent.support_access.failed',
  'credalent.billing.drafts_failed',
  'credalent.owner_change.applied',
  'credalent.owner_change.cancelled',
  'credalent.owner_change.failed',
  // Emails one notification sweep queued and failed to (AIV-P2-183, AIV-P2-231): counts, never an address.
  'credalent.notifications.queued',
  'credalent.notifications.failed',
  // CVs attached in ChatGPT that were stored but never linked (AIV-P1-232): a count, never a file name.
  'credalent.mcp.left_out',
  // Why a sign-in failed: the cause's class name and code (AIV-P0-930). Trusted only because apps/web auth.ts
  // pattern-checks both; any other code that emits these keys must check them the same way.
  'credalent.auth.cause',
  'credalent.auth.cause_code',
  // An uncaught request or browser render error (AIV-P1-401, AIV-P1-347): its digest (alphanumeric, pattern-checked), kind,
  // route template or surface and build. Trusted only because apps/web instrumentation.ts and api/client-error check
  // each value; any other code that emits these keys must check them the same way. Never the error's message.
  'credalent.error.digest',
  'credalent.error.kind',
  'credalent.error.route',
  'credalent.error.surface',
  'credalent.error.build',
  // A database error's SQLSTATE and the names of what it concerns (AIV-P1-552), pattern-checked by `dbFields` in this
  // package; never its message, detail, hint, where or parameters, which can repeat a row's values.
  'db.code',
  'db.constraint',
  'db.table',
  'db.schema',
  'db.routine',
  // The HMAC of an email's recipient (AIV-P0-017): the only form of an address that may be logged.
  'notifications.recipient_hash',
  // The HMAC of a website visitor's address on a team-inbox email (AIV-P5-014), the only form of it that may be logged.
  'notifications.sender_hash',
  'gen_ai.usage.input_tokens',
  'gen_ai.usage.output_tokens',
  // The input tokens the provider read from its prompt cache (AIV-P1-791): a count.
  'gen_ai.usage.cache_read.input_tokens',
];

// Id keys (`workspace.id`, `job_id`, `jobId`, `trace_id`) keep only opaque values: hex and dashes, as UUIDv7 and trace
// ids are. `enduser.id: <an email>` or a GitHub handle under `githubId` is redacted.
const isId = (key: string) => /(^|[._])id$|[a-z0-9]Id$/.test(key);
const OPAQUE = /^[0-9a-f][0-9a-f-]{3,}$/i;
// Keys whose value must be one of a fixed list; any other value exports as "[redacted]", whoever emitted it.
// Emitters type their value from this list (`ListedValue`), so a new word is added here first.
export const LISTED = {
  // The environment every span and log comes from (AIV-P1-124), copied from the resource by the processors below.
  'deployment.environment': ['local', 'dev', 'test', 'pilot', 'prod'],
  // How one AI call ended (AIV-P1-125, packages/ai client.ts); `fallback` when its caller showed a template instead.
  'credalent.ai.outcome': [
    'ok',
    'schema_rejected',
    'citation_rejected',
    'fallback',
    'budget_exceeded',
    'unavailable',
    'circuit_open',
    'content_filtered',
    'source_too_long',
  ],
  // How a tenant token's `auth_time` read at sign-in (AIV-P1-772, apps/web auth.ts).
  'auth.auth_time': ['fresh', 'stale', 'future', 'missing', 'malformed', 'no_start'],
  // A message the worker did not run (AIV-P2-037).
  'credalent.worker.outcome': ['workspace_suspended'],
  // How one CV parse or document read ended (AIV-P1-125): a fixed word, never the file or its text.
  'credalent.evidence.parse_outcome': ['ok', 'failed', 'unreadable', 'too_long'],
  // Who read a CV's text (AIV-P1-753): the free reader, Document Intelligence, or an earlier read of the same file.
  'credalent.evidence.cv_reader': ['local', 'azure', 'kept'],
  // How one link read ended (AIV-P1-470): `read`, or why it could not be (LINK_FAILURES in modules/evidence), never the link.
  'credalent.evidence.link_outcome': [
    'read',
    'refused_url',
    'refused_address',
    'robots',
    'redirects',
    'too_large',
    'not_html',
    'not_found',
    'login_required',
    'status',
    'timeout',
    'network',
    'empty',
  ],
  // The queue a worker message came from (AIV-P1-125): the namespace's queue names (infra/modules/messaging.bicep,
  // storage.bicep), never a payload value.
  'credalent.worker.queue': [
    'assessment',
    'candidates',
    'decisions',
    'evidence',
    'jobs',
    'notifications',
    'malware-scan-results',
  ],
  // Which of the operator bell's reads failed (AIV-P2-230): the ops module's kinds, never an item.
  'credalent.ops.bell_source': [
    'approval',
    'second_ok',
    'support',
    'listing',
    'skills',
    'subscription',
    'plus',
    'trial',
    'master_data',
    'evaluation',
    'team',
    'support_access',
  ],
  // Which email template a send was (AIV-P2-090): the notifications module's template names, never its data.
  'notification.template': [
    'evidence-request',
    'evidence-request-reminder',
    'interview-invitation',
    'interview-scheduled',
    'interview-times',
    'interview-time-picked',
    'scorecard-reminder',
    'scorecard-overdue',
    'member-invitation',
    'pack-shared',
    'pack-reminder',
    'pack-results',
    'application-received',
    'client-responded',
    'evidence-request-answered',
    'rubric-approval',
    'rubric-approved',
    'rubric-returned',
    'workspace-approved',
    'workspace-rejected',
    'link-code',
    'deletion-code',
    'decision-advance',
    'decision-not-advanced',
    'recruiter-message',
    'role-family-request',
    'listing-moderated',
    'needs-you',
    'operator-waiting',
    'operator-summary',
    'question-answered',
    'plus-payment-failed',
    'privacy-check',
    'privacy-done',
    'support-access-request',
    'job-invitation',
    'operator-invitation',
    'operator-role-changed',
    'invoice',
    'sign-in-help',
    'owner-change',
    'owner-change-stopped',
    'places-given',
  ],
  // One MCP tool call from ChatGPT or Claude (AIV-P1-226, apps/web server/mcp.ts): the tool, its client and how it
  // ended, fixed words only; never its arguments or its result.
  'credalent.mcp.tool': [
    'whoami',
    'list_workspaces',
    'switch_workspace',
    'list_jobs',
    'get_job',
    'list_job_types',
    'create_job_draft',
    'get_cv_upload_link',
    'get_ranking',
    'get_candidate_evidence',
    'get_job_progress',
    'add_cvs_from_chat',
    'request_evidence',
    'list_interviews_to_schedule',
    'schedule_interview',
    'get_interview_links',
    'choose_for_interview',
    'send_interview_invitation',
  ],
  'credalent.mcp.client': ['ChatGPT', 'Claude', 'other'],
  // connector_off: a workspace admin has not turned ChatGPT and Claude on there (AIV-P1-227). The first run's stops
  // (AIV-P1-245, features/mcp/domain/firstRun.ts) and a paused workspace's refused write. unconfirmed: a write tool's
  // confirm call whose preview expired, was used or changed; invalid: input a tool refused, such as an unknown job type
  // (AIV-P1-230).
  'credalent.mcp.outcome': [
    'ok',
    'unconfirmed',
    'invalid',
    'forbidden',
    'connector_off',
    'rate_limited',
    'error',
    'no_workspace',
    'choose_workspace',
    'pending_approval',
    'rejected',
    'paused',
  ],
} as const satisfies Record<string, readonly string[]>;
export type ListedValue<K extends keyof typeof LISTED> = (typeof LISTED)[K][number];
const isAllowed = (key: string) =>
  ALLOWED.some((entry) => key === entry || (entry.endsWith('.') && key.startsWith(entry)));

// Dropped, not replaced: the exporter builds URLs and the client location from these, and a placeholder would show
// up there (`ai.location.ip = "[redacted]"`, `?[redacted]` on a request URL).
const DROPPED = new Set(['url.query', 'client.address', 'http.client_ip', 'network.peer.address', 'net.peer.ip']);

// Words that redact a key even when the allowlist covers it (`http.request.header.cookie`, `http.client_ip`,
// `next.span_name`). Over-redacting costs a little debugging; under-redacting leaks a candidate.
const personalData = new Set([
  'email',
  'phone',
  'mobile',
  'name',
  'cv',
  'resume',
  'text',
  'prompt',
  'completion',
  'message',
  'messages',
  'content',
  'body',
  'note',
  'notes',
  'comment',
  'password',
  'secret',
  'token',
  'authorization',
  'cookie',
  'ip',
  // Bound query values (`drizzle.query.params`, postgres.js's `parameters` and `args`): the allowlist drops them
  // already; these words keep them out if a prefix that carries them is ever allowed.
  'params',
  'parameters',
  'args',
]);

/**
 * Adds field names a module stores personal data under, so they are redacted even where the allowlist would keep them
 * (an id-shaped `national_id`). Matched against the whole key, its dot segments and their camelCase/snake words.
 */
export function registerPersonalDataKeys(keys: readonly string[]): void {
  for (const key of keys) personalData.add(key.toLowerCase());
}

// "candidate.emailAddress" -> the whole key, candidate, emailaddress, email, address.
const words = (key: string) =>
  [key, ...key.split('.'), ...key.split(/[^a-zA-Z0-9]+|(?<=[a-z0-9])(?=[A-Z])/)].map((word) => word.toLowerCase());

export const isPersonalDataKey = (key: string): boolean => words(key).some((word) => personalData.has(word));

// A URL or path anywhere in a string loses its query string and fragment: "GET /portal/r?token=abc" -> "GET /portal/r".
// shortcut: a relative path without a leading slash ("portal/r?x") keeps its query; none is emitted today, widen the pattern if one is
// Link tokens are credentials (AIV-P1-041, 231, 312, 199, the live task's AIV-P2-055; client share, delete and logo
// links): a token in a path goes.
// The explicit routes are the documented list; the 32+ character segment rule below catches a future route.
const TOKEN_ROUTES = /\/(r|upload|pick|i|t|share|invited|data-request|l\/delete|l\/logo)\/[A-Za-z0-9_-]{16,}/g;
// A UUID is an opaque id operators follow in a trace, not a credential.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const stripQuery = (value: string): string =>
  value
    .replace(/((?:[a-z][a-z0-9+.-]*:\/\/|\/)[^\s?#]*)[?#]\S*/gi, '$1')
    .replace(TOKEN_ROUTES, '/$1/:token')
    .replace(/(?<=\/)[A-Za-z0-9_-]{32,}(?=\/|\s|$)/g, (segment) => (UUID.test(segment) ? segment : ':token'));

const FRAME = /^\s+at /;
/**
 * The "    at ..." frames of a stack trace, without the error message it starts with. The message is cut out by its
 * own text, because one of its lines can look like a frame ("  at Acme Corp (Dubai:2019:2021)", AIV-P1-454).
 * shortcut: with no message to cut by (not given, or not the one in the stack), only the frames after the last line
 * that is not one are kept, so a frame-shaped last line of the message stays; pass the message wherever it exists.
 */
export function stackFrames(stack: string, message?: unknown): string {
  const at = typeof message === 'string' && message ? stack.indexOf(message) : -1;
  const lines = (at < 0 ? stack : stack.slice(at + (message as string).length)).trimEnd().split('\n');
  return lines.slice(lines.findLastIndex((line) => !FRAME.test(line)) + 1).join('\n');
}
const isStack = (word: string) => word === 'stack' || word === 'stacktrace';

function scrub(path: string, value: unknown, message?: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => scrub(path, item));
  if (value !== null && typeof value === 'object') {
    redact(value as Record<string, unknown>, path);
    return value;
  }
  if (isPersonalDataKey(path)) return REDACTED;
  if (isId(path)) return typeof value === 'string' && OPAQUE.test(value) ? value : REDACTED;
  // Own keys only: `constructor` or `__proto__` must not reach Object.prototype.
  const listed = Object.hasOwn(LISTED, path) ? (LISTED as Record<string, readonly string[]>)[path] : undefined;
  if (listed) return typeof value === 'string' && listed.includes(value) ? value : REDACTED;
  if (!isAllowed(path)) return REDACTED;
  if (typeof value !== 'string') return value;
  return words(path).some(isStack) ? stackFrames(value, message) : stripQuery(value);
}

/** Redacts a record in place, judging each value by its full dotted path (`err.cause.detail`). */
export function redact(record: Record<string, unknown>, parent = ''): void {
  // The entries hold each value as it was: a stack is cut by its sibling message (`err.stack` by `err.message`,
  // `exception.stacktrace` by `exception.message`) even when that message was redacted first.
  const entries = Object.entries(record);
  for (const [key, value] of entries) {
    const path = parent ? `${parent}.${key}` : key;
    const sibling = key.replace(/stack(trace)?$/i, 'message');
    if (DROPPED.has(path)) delete record[key];
    else record[key] = scrub(path, value, sibling === key ? undefined : entries.find(([k]) => k === sibling)?.[1]);
  }
}

// An outbound call goes to someone else's URL, whose path can name a person (a CV link from an imported sheet,
// AIV-P1-103, or a candidate's portfolio page): a client span keeps the origin only. Inbound paths carry opaque ids.
const originOnly = (attributes: Record<string, unknown>) => {
  for (const key of ['url.full', 'http.url']) {
    const value = attributes[key];
    if (typeof value !== 'string') continue;
    attributes[key] = URL.canParse(value) ? new URL(value).origin : REDACTED;
  }
  for (const key of ['url.path', 'url.template', 'http.target', 'http.route']) delete attributes[key];
};

const done = async () => {};
// Azure Monitor's exporter leaves resource attributes out of each item, so OTEL_RESOURCE_ATTRIBUTES' environment
// (set per app in infra/) is copied onto every span and log, then judged by `redact` like any other value.
const ENVIRONMENT = 'deployment.environment';
const environmentOf = (resource: { attributes: Record<string, unknown> }) => resource.attributes[ENVIRONMENT];
// Names are read-only in the SDK's types but plain properties on the ended span; the exporter reads them as is.
const rename = (named: { name: string }) => ((named as { name: string }).name = stripQuery(named.name));

/** Runs before the exporting batch processor (the distro puts user processors in between). */
export const redactingSpanProcessor: SpanProcessor = {
  onStart: () => {},
  onEnd: (span: ReadableSpan) => {
    rename(span);
    if (span.kind === SpanKind.CLIENT) originOnly(span.attributes as Record<string, unknown>);
    const environment = environmentOf(span.resource);
    if (environment !== undefined) (span.attributes as Record<string, unknown>)[ENVIRONMENT] = environment;
    redact(span.attributes as Record<string, unknown>);
    for (const event of span.events) {
      rename(event);
      if (event.attributes) redact(event.attributes as Record<string, unknown>);
    }
  },
  forceFlush: done,
  shutdown: done,
};

export const redactingLogRecordProcessor: LogRecordProcessor = {
  onEmit: (record: SdkLogRecord) => {
    const environment = environmentOf(record.resource);
    if (environment !== undefined) record.setAttribute(ENVIRONMENT, environment as string);
    redact(record.attributes as Record<string, unknown>);
    // Azure Monitor's exporter leaves `error.type` out of a log's custom dimensions (it maps it on spans only), so the
    // error name every fallback log carries is copied, already redacted, to `err.type` (AIV-P1-173).
    const type = record.attributes['error.type'];
    if (type !== undefined && record.attributes['err.type'] === undefined) record.setAttribute('err.type', type);
    if (typeof record.body === 'string') record.body = stripQuery(record.body);
    // The last line of defence must not rely on the emitter: any other body (object, array, Error, URL, number, boolean)
    // is replaced whole, never walked, so nothing of it is exported and the emitter's own object is untouched (AIV-P1-164).
    else if (record.body !== undefined) record.body = REDACTED;
  },
  forceFlush: done,
  shutdown: done,
};
