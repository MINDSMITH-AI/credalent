-- Custom migration (drizzle-kit generate --custom), AIV-P1-558: publishes the next catalogue version, a copy of the latest
-- published one with the first skills: 45 AI and LLM engineering skills across prompt design, retrieval, evaluation, orchestration,
-- serving and safety, each with a category, a description, five level descriptions, aliases and links to the AI and LLM
-- competencies (the starters of the job types). Published versions never change (ADR-013 point 4), so the skills arrive
-- as a new version, built as a draft and then published; jobs pinned to an earlier version are untouched.
-- The texts are synthetic and generic: public product names (Azure OpenAI, LangChain, LlamaIndex, FastAPI) are named as the
-- products they are, and nothing names a company's internal tool. The skills for the other job types follow in a later ticket.
-- An open draft would publish later under a lower number, hidden behind this version, so the migration stops instead:
-- publish or discard the draft first, then deploy again. A link to a starter an operator has since renamed or archived is
-- skipped with a notice, so the deploy goes on. Like 0017, 0029 and 0038 it writes no platform audit row; the version row
-- records system:seed and the reason.
DO $$
DECLARE
  latest integer;
  tbl text;
  cols text;
  wanted integer;
  linked integer;
BEGIN
  IF EXISTS (SELECT 1 FROM "jobs"."catalogue_version" WHERE status = 'draft') THEN
    RAISE EXCEPTION 'AIV-P1-558: publish or discard the open catalogue draft before this migration runs.';
  END IF;
  SELECT max(version) INTO latest FROM "jobs"."catalogue_version";
  INSERT INTO "jobs"."catalogue_version" ("version", "status", "created_by", "created_at")
  VALUES (latest + 1, 'draft', 'system:seed', now());
  -- Parents before children (foreign keys); every column but version, as a draft copies them.
  FOREACH tbl IN ARRAY ARRAY['catalogue_family', 'catalogue_job_type', 'catalogue_region', 'catalogue_pack', 'catalogue_pack_competency',
      'catalogue_regional_hint', 'catalogue_skill', 'catalogue_skill_alias', 'catalogue_skill_link'] LOOP
    SELECT string_agg(quote_ident(column_name), ', ') INTO cols FROM information_schema.columns
      WHERE table_schema = 'jobs' AND table_name = tbl AND column_name <> 'version';
    EXECUTE format('INSERT INTO jobs.%I (version, %s) SELECT $1, %s FROM jobs.%I WHERE version = $2', tbl, cols, cols, tbl)
      USING latest + 1, latest;
  END LOOP;
  -- A key an operator already used keeps the operator's skill: the seed skips it and its aliases and links.
  INSERT INTO "jobs"."catalogue_skill" ("version", "key", "position", "name", "category", "description", "level_1", "level_2", "level_3", "level_4", "level_5")
  SELECT latest + 1, v.k, v.p + coalesce((SELECT max(position) + 1 FROM "jobs"."catalogue_skill" WHERE version = latest + 1), 0), v.n, v.c, v.d, v.l1, v.l2, v.l3, v.l4, v.l5
  FROM (VALUES
    ('prompt_design', 0, 'Prompt design', 'method', 'Writing and revising the instructions, examples and constraints a language model works from, and checking the effect of each change.', 'Writes a prompt that works on the examples tried and cannot say why a change helped.', 'Separates instructions, context and output format, and tries a change against a few saved examples.', 'Designs prompts for a feature against a test set, with failure cases named and fixed one at a time.', 'Owns the prompts of a production feature, with versioned changes and measured results on every release.', 'Sets prompt practice for several teams, including review rules, shared test sets and a record of what did not work.'),
    ('structured_output', 1, 'Structured output and schema validation', 'technical', 'Getting a model to answer in a fixed shape and rejecting any answer that does not match it.', 'Asks a model for JSON and parses the reply by hand.', 'Uses a schema with the provider''s structured output feature and handles a failed parse with a retry.', 'Validates every model answer against a schema in code, rejects the failures and counts how often they happen.', 'Designs schemas that make wrong answers hard to express, and tracks schema failures per prompt version.', 'Defines the schema and rejection rules several services share, with a record of the failures that shaped them.'),
    ('few_shot_prompting', 2, 'Few-shot example selection', 'method', 'Choosing and ordering worked examples in a prompt so that the model follows the intended pattern.', 'Pastes a couple of examples into a prompt without checking their effect.', 'Picks examples that cover the main cases and compares answers with and without them.', 'Selects examples to cover edge cases, checks for leakage into the test set and keeps them under review.', 'Chooses examples per request from a store, with measured gains and a limit on prompt size.', 'Sets the rules for examples across products, including how they are reviewed, retired and kept out of test data.'),
    ('prompt_versioning', 3, 'Prompt versioning and change control', 'method', 'Keeping every prompt under version control and releasing a change only with evidence of its effect.', 'Edits a prompt in place in the code with no record of the old one.', 'Keeps prompts in files under version control with the model and settings they were used with.', 'Releases a prompt change with its test results and can roll it back.', 'Runs a review for prompt changes with test results attached, and records the prompt version on every model call.', 'Governs prompt changes across teams, with release rules, owners and a trail that answers why an output changed.'),
    ('context_management', 4, 'Context window management', 'technical', 'Deciding what goes into the limited context of a model and what is left out, summarised or fetched later.', 'Sends whole documents and conversations and meets the length limit by trial.', 'Trims or splits input to fit the limit and knows what was dropped.', 'Builds the context from ranked parts with a token budget and tests what each part adds.', 'Designs context for long tasks, with summaries, references and checks that nothing needed is cut.', 'Sets context rules for several features, with budgets tied to cost and quality results.'),
    ('tool_calling', 5, 'Tool and function calling', 'technical', 'Letting a model request actions from defined tools and handling the results safely.', 'Calls one function from a model answer by parsing the text.', 'Defines tools with schemas and runs the one the model picks.', 'Validates tool arguments, handles tool errors and limits what each tool may do.', 'Designs a tool set with clear names, narrow permissions and tests for wrong and missing calls.', 'Owns the tool interface standards for several agents, with permission reviews and call audits.'),
    ('retrieval_augmented_generation', 6, 'Retrieval-augmented generation', 'method', 'Answering from retrieved source text so that each answer can be traced to what it came from.', 'Follows a tutorial to put documents in a store and ask questions of them.', 'Builds a pipeline of retrieval and generation for one document set and checks a few answers by hand.', 'Measures retrieval and answer quality separately, and fixes the stage that fails.', 'Owns a production pipeline with source citations, freshness rules and measured answer quality.', 'Sets the design for several pipelines, including evaluation, access rules per source and failure handling.'),
    ('vector_search', 7, 'Vector search', 'technical', 'Finding items by closeness of their embeddings, with the index, filters and trade-offs that involves.', 'Runs a similarity query on a hosted vector store with default settings.', 'Chooses an index type and distance measure for a dataset and filters on metadata.', 'Tunes index settings against recall and latency measured on a labelled set.', 'Runs a vector index in production with reindexing, filtering and measured recall.', 'Decides the search architecture for several products, with benchmarks that justify each choice.'),
    ('embedding_models', 8, 'Embedding model selection', 'technical', 'Choosing, testing and changing the model that turns text into vectors.', 'Uses the default embedding model of a library.', 'Compares two embedding models on a small set of questions.', 'Evaluates models on the real documents with a labelled set and records the result.', 'Plans a model change with re-embedding, dual running and a measured before and after.', 'Sets selection and migration rules for several teams, with cost, language coverage and quality evidence.'),
    ('document_chunking', 9, 'Document parsing and chunking', 'method', 'Turning source files into pieces that retrieval can find and a model can use.', 'Splits text into fixed-size pieces.', 'Splits on headings and paragraphs and keeps the source and position of each piece.', 'Handles tables, lists and scanned pages, and tests chunk size against retrieval results.', 'Builds a parsing pipeline per document type with quality checks and reprocessing.', 'Sets the parsing and chunking standard for several sources, with measured effect on answers.'),
    ('retrieval_reranking', 10, 'Retrieval and reranking', 'technical', 'Reordering the first results of a search with a stronger model so the best passages reach the prompt.', 'Takes the top results of a vector search as they come.', 'Adds a reranking step from a library and checks a few queries.', 'Measures the gain of reranking on a labelled set against its added latency and cost.', 'Runs reranking in production with limits on candidates, fallbacks and monitored gains.', 'Decides when to train, buy or drop a reranker across products, with evidence for each case.'),
    ('hybrid_search', 11, 'Hybrid search', 'technical', 'Combining keyword and vector search and merging their results.', 'Knows keyword search and vector search differ.', 'Runs both searches and merges the lists with a simple rule.', 'Tunes the merge with a labelled set and explains which queries each side wins.', 'Runs hybrid search in production with weights reviewed against measured results.', 'Sets the search design for several products, with shared test queries and cost limits.'),
    ('query_rewriting', 12, 'Query understanding and rewriting', 'method', 'Changing a user''s question into one a search can answer well.', 'Passes the question to search as typed.', 'Rewrites follow-up questions using the conversation so far.', 'Expands or splits queries and measures the effect on retrieval of each rule.', 'Runs query rewriting in production with checks that it does not change the meaning.', 'Sets the approach for several products, with shared test sets and limits on added latency.'),
    ('index_freshness', 13, 'Index maintenance and freshness', 'method', 'Keeping a search index in step with its sources, including updates, deletions and reindexing.', 'Builds the index once from a set of files.', 'Re-runs the build on a schedule and removes documents that were deleted.', 'Updates only what changed, records when each item was indexed and tests deletions.', 'Runs index updates in production with lag monitored and rebuilds that do not interrupt search.', 'Sets freshness and deletion rules for several indexes, including how a removal request reaches every copy.'),
    ('llm_evaluation', 14, 'LLM evaluation design', 'method', 'Designing tests that show whether a language model feature does its job and whether a change made it better or worse.', 'Reads some answers and decides they look right.', 'Writes a set of questions with expected answers and runs it before a release.', 'Designs metrics for each failure type, separates them and reports the results with their limits.', 'Owns the evaluation of a production feature, with gates on release and results kept over time.', 'Sets evaluation practice across teams, including what must be measured before launch and how results are audited.'),
    ('golden_datasets', 15, 'Golden datasets and test cases', 'method', 'Building and maintaining the labelled cases a feature is tested against.', 'Collects a handful of example questions.', 'Writes cases with expected answers and the source each answer comes from.', 'Covers failure types and edge cases, labels them consistently and keeps test data out of prompts.', 'Grows the set from production failures with review of every added case.', 'Sets how several teams build, share and retire test sets, with checks for leakage and drift.'),
    ('llm_as_judge', 16, 'Model-graded evaluation', 'method', 'Using a model to score the output of another, and checking that the judge itself can be trusted.', 'Asks a model whether an answer is good.', 'Writes a scoring prompt with a rubric and compares it to a few human scores.', 'Measures agreement with human scores on a labelled set and fixes the rubric where they differ.', 'Runs a judge in the release gate with known weak spots recorded and periodic re-checks.', 'Sets when a model judge may be used across teams and what human evidence it must be checked against.'),
    ('retrieval_metrics', 17, 'Retrieval quality metrics', 'technical', 'Measuring whether search returns the right passages, with metrics such as recall at k and rank-based scores.', 'Looks at the top results for a few queries.', 'Computes recall at k on a small labelled set.', 'Reports recall and rank-based scores by query type and explains the misses.', 'Tracks retrieval metrics per release and links drops to their causes.', 'Sets the metrics and labelled sets several products share, with their limits written down.'),
    ('evaluation_gates', 18, 'Evaluation gates in CI', 'method', 'Running tests on every change to a prompt, model or index and blocking a release that gets worse.', 'Runs the tests by hand before a release.', 'Runs an evaluation job on pull requests and reads its report.', 'Fails the build when a metric drops past a set limit and keeps the reports.', 'Keeps the gate fast and stable, handles noisy results and records every exception.', 'Sets the gate rules for several teams, including limits, ownership and what an exception costs.'),
    ('human_review_labelling', 19, 'Human review and labelling', 'method', 'Using people to label and review model output, with guidance that gives consistent results.', 'Reviews outputs informally.', 'Writes labelling instructions and labels a sample.', 'Measures agreement between reviewers and revises the guidance where they disagree.', 'Runs a review process with sampling, escalation and a record of decisions.', 'Sets review standards across teams, including training, quality checks and how labels feed back into tests.'),
    ('quality_monitoring', 20, 'Quality monitoring in production', 'method', 'Watching the quality of live model answers and acting when it drops.', 'Reads error logs when users complain.', 'Samples live answers for review each week.', 'Tracks quality measures per prompt and model version and alerts on a drop.', 'Links live failures back to the test set and release decisions, with review of every alert.', 'Sets monitoring rules for several services, with shared measures and response times.'),
    ('agent_design', 21, 'Agent design', 'method', 'Building systems where a model plans steps, uses tools and checks its own progress within set limits.', 'Runs a sample agent from a tutorial.', 'Builds an agent with a few tools and a step limit and reads its traces.', 'Adds limits, retries and checks, and tests the agent on tasks it should refuse.', 'Runs an agent in production with permissions, audit logs and measured task success.', 'Sets agent design rules for several teams, including approval steps and what an agent may never do alone.'),
    ('workflow_orchestration', 22, 'LLM workflow orchestration', 'method', 'Splitting a task into steps of model calls and code, with state, retries and checks between them.', 'Chains two prompts one after the other.', 'Splits a task into steps and passes results between them with error handling.', 'Adds branching, retries and a record of each step, and tests the steps one by one.', 'Runs workflows in production that resume after failure and show each step''s result.', 'Sets the workflow design several teams use, with step contracts, limits and run histories.'),
    ('langchain', 23, 'LangChain', 'framework', 'The Python framework for building language model applications from chains, tools and retrievers.', 'Runs the framework''s quickstart.', 'Builds a small application with its chains and a retriever.', 'Replaces framework defaults where they hide a problem and tests the pieces.', 'Runs framework-based services in production and manages its version changes.', 'Decides where the framework helps and where plain code is clearer, with the reasons recorded.'),
    ('langchain_js', 24, 'LangChain.js', 'framework', 'The JavaScript and TypeScript framework for building language model applications; a separate library from the Python one.', 'Runs the library''s quickstart.', 'Builds a small application with its chains and a retriever in TypeScript.', 'Replaces library defaults where they hide a problem and tests the pieces.', 'Runs library-based services in production and manages its version changes.', 'Decides where the library helps and where plain code is clearer, with the reasons recorded.'),
    ('llamaindex', 25, 'LlamaIndex', 'framework', 'A framework for connecting language models to document sources, indexes and query engines.', 'Runs the quickstart over a folder of files.', 'Builds an index and a query engine for one source and checks a few answers.', 'Customises parsing and retrieval, and tests them against a labelled set.', 'Runs framework-based retrieval in production and manages its version changes.', 'Decides where the framework helps and where plain code is clearer, with the reasons recorded.'),
    ('azure_openai', 26, 'Azure OpenAI', 'tool', 'Using language models through the Azure OpenAI service: deployments, quotas, content filters and regional settings.', 'Calls a deployed model with the sample code.', 'Creates deployments, sets quotas and handles the service''s errors.', 'Configures content filters, regions and keys, and monitors usage per deployment.', 'Runs services on the platform with quota planning, fallbacks and cost reports.', 'Sets platform standards for several teams, including model upgrades, regional rules and access control.'),
    ('conversation_memory', 27, 'Conversation state and memory', 'technical', 'Keeping what a conversation needs from earlier turns without exceeding limits or keeping what should be forgotten.', 'Sends the full chat history on every call.', 'Keeps the last turns and a summary of older ones.', 'Stores facts the user gave with their source, and tests that wrong ones can be corrected.', 'Runs memory in production with retention limits, deletion on request and measured effects on answers.', 'Sets memory and retention rules for several products, with review of what is kept and why.'),
    ('llm_serving', 28, 'Model serving and inference APIs', 'technical', 'Putting model calls behind a service that others can depend on, with limits, timeouts and versions.', 'Calls a model API from a script.', 'Wraps model calls in a service with timeouts and error handling.', 'Adds queues, limits and version pinning, and load-tests the service.', 'Runs a model service in production with capacity planning, rollouts and on-call notes.', 'Sets serving standards for several teams, with capacity rules, rollout practice and incident reviews.'),
    ('streaming_responses', 29, 'Streaming responses', 'technical', 'Sending a model''s answer to the user as it is produced, and handling interruptions.', 'Prints streamed tokens in a console.', 'Streams an answer to a web page and handles a closed connection.', 'Handles errors part-way through a stream and tests slow and dropped clients.', 'Runs streaming in production with proxy settings, timeouts and measured time to first token.', 'Sets streaming practice for several services, with shared client and server behaviour.'),
    ('latency_optimisation', 30, 'Latency optimisation', 'technical', 'Making model-backed requests faster by measuring where the time goes and removing it.', 'Notices that a request is slow.', 'Times each stage of a request and finds the slowest.', 'Cuts latency with smaller prompts, parallel calls or a smaller model, and measures each change.', 'Owns latency targets for a feature, with a budget per stage and tracked results.', 'Sets latency budgets across products, with shared measures and trade-offs written against quality and cost.'),
    ('token_cost_control', 31, 'Token cost control', 'method', 'Keeping the cost of model calls within a budget without losing the quality that matters.', 'Reads the monthly bill.', 'Counts tokens per request and sets a limit on prompt size.', 'Reports cost per feature, and cuts it with caching, shorter prompts or smaller models, measuring quality after.', 'Owns a cost budget with alerts, per-request limits and a record of every trade-off made.', 'Sets cost rules for several products, with shared reports and approval for the largest uses.'),
    ('response_caching', 32, 'Response and prompt caching', 'technical', 'Reusing earlier results to save cost and time, without serving stale or wrong answers.', 'Saves the answer to a repeated question in memory.', 'Caches answers with an expiry and a key that includes the model and prompt version.', 'Uses provider prompt caching and measures its hit rate and savings.', 'Runs caches in production with invalidation rules and checks that no answer crosses a data boundary.', 'Sets caching rules for several services, including what may never be cached.'),
    ('retries_fallbacks', 33, 'Rate limits, retries and fallbacks', 'technical', 'Keeping a service working when a model provider is slow, limited or down.', 'Retries a failed call a fixed number of times.', 'Backs off on rate-limit errors and sets timeouts.', 'Adds a fallback model or a clear error, and tests provider outages.', 'Runs a circuit breaker and capacity plan in production, with outage drills and measured effects.', 'Sets reliability rules for several services, with shared limits and review of every outage.'),
    ('async_python_services', 34, 'Async Python services', 'technical', 'Writing Python services that handle many waiting model and database calls at once.', 'Writes scripts and simple synchronous handlers.', 'Uses async functions for network calls and knows what blocks the loop.', 'Runs calls in parallel with limits, and handles cancellation and errors.', 'Finds and removes blocking code in a live service, with load tests that show the gain.', 'Sets async practice for several services, with shared limits, tests and review of failures.'),
    ('fastapi', 35, 'FastAPI', 'framework', 'Building Python web services with the FastAPI framework.', 'Builds a small endpoint from the documentation.', 'Builds a service with request models, dependencies and tests.', 'Handles errors, authentication and background work, and tests each.', 'Runs services in production with tracing, versioned routes and load tests.', 'Sets the service template several teams use, with its upgrade and security practice.'),
    ('ai_tracing', 36, 'Tracing and observability for AI services', 'technical', 'Recording what each model call did so that a slow, wrong or costly answer can be traced.', 'Prints logs around a model call.', 'Logs model, token counts and latency per call without logging user text.', 'Traces a request across retrieval, model calls and tools, with identifiers instead of content.', 'Builds dashboards and alerts from traces and uses them to find real faults.', 'Sets tracing rules for several services, including what may never be recorded.'),
    ('model_fine_tuning', 37, 'Fine-tuning and adaptation', 'method', 'Adapting a model to a task with extra training, and judging whether it beats better prompts or retrieval.', 'Knows what fine-tuning is.', 'Runs a fine-tune on a prepared set and compares the result with the base model.', 'Prepares and checks the training data, and tests for loss of other abilities.', 'Decides between prompting, retrieval and fine-tuning with measured evidence and runs the tuned model in production.', 'Sets when adaptation is worth its cost across teams, with data, evaluation and rollback rules.'),
    ('prompt_injection_defence', 38, 'Prompt injection defence', 'technical', 'Stopping instructions hidden in untrusted text from steering a model or its tools.', 'Knows that documents can contain instructions.', 'Separates instructions from untrusted text in prompts and limits tool permissions.', 'Tests a feature with injected instructions and fixes the paths that follow them.', 'Designs so that injected text can only produce a proposal a person confirms, and keeps attack tests in the release gate.', 'Sets defence rules for several products, with shared attack sets and reviews of every incident.'),
    ('output_guardrails', 39, 'Output validation and guardrails', 'technical', 'Checking what a model says before anyone sees it or acts on it.', 'Reads outputs by eye.', 'Checks outputs against a schema and a list of banned content.', 'Adds checks for unsupported claims and unsafe content, and measures their misses and false alarms.', 'Runs layered checks in production with logs of what was blocked and why.', 'Sets guardrail standards for several products, with shared tests and review of every miss.'),
    ('pii_redaction', 40, 'Personal data redaction', 'technical', 'Removing personal details from text before it is sent to a model or stored.', 'Knows personal data should not go into prompts.', 'Masks obvious identifiers with patterns before a call.', 'Tests redaction on realistic text and handles names, numbers and mixed languages.', 'Runs redaction in production with measured misses, and keeps what was redacted out of logs.', 'Sets redaction rules for several services, with shared tests and review of every leak.'),
    ('grounding_citations', 41, 'Grounding and citation checking', 'method', 'Making every claim in an answer point to a source that was supplied, and checking that it does.', 'Asks the model to mention its sources.', 'Returns passage identifiers with each answer.', 'Checks in code that every cited source exists and supports the claim, and drops answers that fail.', 'Measures unsupported claims per release and reports them with the failing cases.', 'Sets citation rules for several products, including how a claim without a source is labelled.'),
    ('ai_fairness_testing', 42, 'Fairness testing of AI output', 'domain', 'Testing that a model feature treats people the same way where it should, and finding where it does not.', 'Knows that model output can be biased.', 'Runs the same input with details changed and compares results by eye.', 'Builds paired test cases for named risks and reports differences with their sizes.', 'Runs fairness tests in the release gate and fixes the causes the tests find.', 'Sets fairness testing standards for several products, with reviews that include affected groups.'),
    ('human_in_the_loop', 43, 'Human-in-the-loop design', 'method', 'Designing a feature so that a person reviews and confirms what a model proposes before anything changes.', 'Lets a person see the model output.', 'Adds a confirm step before an action that changes data.', 'Shows the evidence for each proposal, and records who confirmed it and when.', 'Measures how often people change or reject proposals and uses that to improve the feature.', 'Sets rules for several products on which actions always need a person, with review of exceptions.'),
    ('explaining_ai_limits', 44, 'Explaining AI limits to stakeholders', 'behavioural', 'Telling non-technical people plainly what an AI system can and cannot do, and how sure its results are.', 'Describes the system in technical terms only.', 'Explains what the system does and one limit in plain words.', 'Prepares a short note of limits and example failures for each release.', 'Sets expectations with customers and managers, backed by measured results and open problems.', 'Shapes how an organisation talks about AI results, with standard wording for limits and uncertainty.')
  ) AS v(k, p, n, c, d, l1, l2, l3, l4, l5)
  WHERE NOT EXISTS (SELECT 1 FROM "jobs"."catalogue_skill" s WHERE s.version = latest + 1 AND s.key = v.k);
  INSERT INTO "jobs"."catalogue_skill_alias" ("version", "skill_key", "normalised", "alias")
  SELECT latest + 1, v.k, v.nrm, v.a
  FROM (VALUES
    ('prompt_design', 'prompt engineering', 'Prompt engineering'),
    ('prompt_design', 'prompting', 'Prompting'),
    ('structured_output', 'structured outputs', 'Structured outputs'),
    ('structured_output', 'json schema outputs', 'JSON schema outputs'),
    ('few_shot_prompting', 'in context learning', 'In-context learning'),
    ('few_shot_prompting', 'few shot prompting', 'Few-shot prompting'),
    ('prompt_versioning', 'prompt management', 'Prompt management'),
    ('prompt_versioning', 'prompt version control', 'Prompt version control'),
    ('context_management', 'context engineering', 'Context engineering'),
    ('context_management', 'context window', 'Context window'),
    ('tool_calling', 'function calling', 'Function calling'),
    ('tool_calling', 'tool use', 'Tool use'),
    ('retrieval_augmented_generation', 'rag', 'RAG'),
    ('vector_search', 'semantic search', 'Semantic search'),
    ('vector_search', 'ann search', 'ANN search'),
    ('vector_search', 'approximate nearest neighbour search', 'Approximate nearest neighbour search'),
    ('embedding_models', 'text embeddings', 'Text embeddings'),
    ('embedding_models', 'embeddings', 'Embeddings'),
    ('document_chunking', 'text splitting', 'Text splitting'),
    ('document_chunking', 'chunking strategy', 'Chunking strategy'),
    ('retrieval_reranking', 'reranker', 'Reranker'),
    ('retrieval_reranking', 'cross encoder reranking', 'Cross-encoder reranking'),
    ('retrieval_reranking', 'reranking', 'Reranking'),
    ('hybrid_search', 'lexical and semantic search', 'Lexical and semantic search'),
    ('hybrid_search', 'keyword and vector search', 'Keyword and vector search'),
    ('query_rewriting', 'query expansion', 'Query expansion'),
    ('query_rewriting', 'query rewriting', 'Query rewriting'),
    ('index_freshness', 'index refresh', 'Index refresh'),
    ('index_freshness', 'reindexing', 'Reindexing'),
    ('llm_evaluation', 'evals', 'Evals'),
    ('llm_evaluation', 'llm evals', 'LLM evals'),
    ('llm_evaluation', 'evaluation harness', 'Evaluation harness'),
    ('golden_datasets', 'evaluation datasets', 'Evaluation datasets'),
    ('golden_datasets', 'test sets', 'Test sets'),
    ('llm_as_judge', 'llm as judge', 'LLM-as-judge'),
    ('llm_as_judge', 'model graded evals', 'Model-graded evals'),
    ('retrieval_metrics', 'recall at k', 'Recall at k'),
    ('retrieval_metrics', 'search relevance metrics', 'Search relevance metrics'),
    ('retrieval_metrics', 'ndcg', 'nDCG'),
    ('evaluation_gates', 'eval regression testing', 'Eval regression testing'),
    ('evaluation_gates', 'prompt regression tests', 'Prompt regression tests'),
    ('human_review_labelling', 'annotation', 'Annotation'),
    ('human_review_labelling', 'data labelling', 'Data labelling'),
    ('quality_monitoring', 'production quality monitoring', 'Production quality monitoring'),
    ('quality_monitoring', 'model quality monitoring', 'Model quality monitoring'),
    ('agent_design', 'ai agents', 'AI agents'),
    ('agent_design', 'agentic workflows', 'Agentic workflows'),
    ('workflow_orchestration', 'prompt chaining', 'Prompt chaining'),
    ('workflow_orchestration', 'llm pipelines', 'LLM pipelines'),
    ('azure_openai', 'aoai', 'AOAI'),
    ('azure_openai', 'azure openai service', 'Azure OpenAI Service'),
    ('conversation_memory', 'chat memory', 'Chat memory'),
    ('conversation_memory', 'session memory', 'Session memory'),
    ('llm_serving', 'llm inference', 'LLM inference'),
    ('llm_serving', 'inference apis', 'Inference APIs'),
    ('streaming_responses', 'token streaming', 'Token streaming'),
    ('streaming_responses', 'server sent events', 'Server-sent events'),
    ('latency_optimisation', 'latency tuning', 'Latency tuning'),
    ('latency_optimisation', 'response time optimisation', 'Response time optimisation'),
    ('token_cost_control', 'llm cost optimisation', 'LLM cost optimisation'),
    ('token_cost_control', 'token budgeting', 'Token budgeting'),
    ('token_cost_control', 'ai cost management', 'AI cost management'),
    ('response_caching', 'semantic caching', 'Semantic caching'),
    ('response_caching', 'prompt caching', 'Prompt caching'),
    ('retries_fallbacks', 'model fallback', 'Model fallback'),
    ('retries_fallbacks', 'provider failover', 'Provider failover'),
    ('async_python_services', 'asyncio', 'asyncio'),
    ('async_python_services', 'python async', 'Python async'),
    ('ai_tracing', 'llm observability', 'LLM observability'),
    ('ai_tracing', 'model call tracing', 'Model call tracing'),
    ('model_fine_tuning', 'model fine tuning', 'Model fine-tuning'),
    ('model_fine_tuning', 'lora fine tuning', 'LoRA fine-tuning'),
    ('prompt_injection_defence', 'injection hardening', 'Injection hardening'),
    ('prompt_injection_defence', 'prompt injection protection', 'Prompt injection protection'),
    ('output_guardrails', 'guardrails', 'Guardrails'),
    ('output_guardrails', 'output filtering', 'Output filtering'),
    ('pii_redaction', 'pii redaction', 'PII redaction'),
    ('pii_redaction', 'data minimisation for prompts', 'Data minimisation for prompts'),
    ('grounding_citations', 'source attribution', 'Source attribution'),
    ('grounding_citations', 'citation checking', 'Citation checking'),
    ('ai_fairness_testing', 'bias evaluation', 'Bias evaluation'),
    ('ai_fairness_testing', 'bias testing', 'Bias testing'),
    ('human_in_the_loop', 'human oversight', 'Human oversight'),
    ('human_in_the_loop', 'human review step', 'Human review step'),
    ('explaining_ai_limits', 'ai expectation setting', 'AI expectation setting'),
    ('explaining_ai_limits', 'communicating ai limits', 'Communicating AI limits')
  ) AS v(k, nrm, a)
  WHERE EXISTS (SELECT 1 FROM "jobs"."catalogue_skill" s WHERE s.version = latest + 1 AND s.key = v.k AND s.name <> v.a)
  ON CONFLICT DO NOTHING;
  -- Links name a starter competency by its name, so one the operators renamed or archived is left out.
  INSERT INTO "jobs"."catalogue_skill_link" ("version", "skill_key", "pack_key", "competency_key", "competency", "importance", "role")
  SELECT latest + 1, v.k, '', v.ck, v.c, v.i, v.r
  FROM (VALUES
    ('prompt_design', 'llm systems in production', 'LLM systems in production', 4, 'fundamental'),
    ('prompt_design', 'working with ai systems', 'Working with AI systems', 3, 'supporting'),
    ('structured_output', 'llm systems in production', 'LLM systems in production', 4, 'fundamental'),
    ('structured_output', 'python service engineering', 'Python service engineering', 2, 'supporting'),
    ('few_shot_prompting', 'llm systems in production', 'LLM systems in production', 3, 'supporting'),
    ('prompt_versioning', 'llm systems in production', 'LLM systems in production', 3, 'fundamental'),
    ('prompt_versioning', 'cost and reliability', 'Cost and reliability', 2, 'supporting'),
    ('context_management', 'llm systems in production', 'LLM systems in production', 4, 'fundamental'),
    ('context_management', 'cost and reliability', 'Cost and reliability', 3, 'supporting'),
    ('tool_calling', 'llm systems in production', 'LLM systems in production', 4, 'fundamental'),
    ('tool_calling', 'working with ai systems', 'Working with AI systems', 3, 'supporting'),
    ('retrieval_augmented_generation', 'retrieval and evaluation', 'Retrieval and evaluation', 5, 'fundamental'),
    ('retrieval_augmented_generation', 'llm systems in production', 'LLM systems in production', 4, 'fundamental'),
    ('vector_search', 'retrieval and evaluation', 'Retrieval and evaluation', 5, 'fundamental'),
    ('embedding_models', 'retrieval and evaluation', 'Retrieval and evaluation', 4, 'fundamental'),
    ('document_chunking', 'retrieval and evaluation', 'Retrieval and evaluation', 4, 'fundamental'),
    ('retrieval_reranking', 'retrieval and evaluation', 'Retrieval and evaluation', 4, 'fundamental'),
    ('hybrid_search', 'retrieval and evaluation', 'Retrieval and evaluation', 3, 'supporting'),
    ('query_rewriting', 'retrieval and evaluation', 'Retrieval and evaluation', 3, 'supporting'),
    ('index_freshness', 'retrieval and evaluation', 'Retrieval and evaluation', 2, 'supporting'),
    ('index_freshness', 'cost and reliability', 'Cost and reliability', 3, 'supporting'),
    ('llm_evaluation', 'retrieval and evaluation', 'Retrieval and evaluation', 5, 'fundamental'),
    ('llm_evaluation', 'llm systems in production', 'LLM systems in production', 4, 'fundamental'),
    ('llm_evaluation', 'modelling and evaluation', 'Modelling and evaluation', 3, 'supporting'),
    ('golden_datasets', 'retrieval and evaluation', 'Retrieval and evaluation', 4, 'fundamental'),
    ('llm_as_judge', 'retrieval and evaluation', 'Retrieval and evaluation', 3, 'supporting'),
    ('retrieval_metrics', 'retrieval and evaluation', 'Retrieval and evaluation', 4, 'fundamental'),
    ('evaluation_gates', 'llm systems in production', 'LLM systems in production', 3, 'supporting'),
    ('evaluation_gates', 'retrieval and evaluation', 'Retrieval and evaluation', 3, 'supporting'),
    ('human_review_labelling', 'retrieval and evaluation', 'Retrieval and evaluation', 3, 'supporting'),
    ('quality_monitoring', 'llm systems in production', 'LLM systems in production', 4, 'fundamental'),
    ('quality_monitoring', 'cost and reliability', 'Cost and reliability', 3, 'supporting'),
    ('agent_design', 'llm systems in production', 'LLM systems in production', 4, 'fundamental'),
    ('agent_design', 'working with ai systems', 'Working with AI systems', 3, 'supporting'),
    ('workflow_orchestration', 'llm systems in production', 'LLM systems in production', 3, 'supporting'),
    ('langchain', 'llm systems in production', 'LLM systems in production', 2, 'supporting'),
    ('langchain_js', 'llm systems in production', 'LLM systems in production', 2, 'supporting'),
    ('llamaindex', 'retrieval and evaluation', 'Retrieval and evaluation', 2, 'supporting'),
    ('azure_openai', 'llm systems in production', 'LLM systems in production', 3, 'supporting'),
    ('azure_openai', 'python service engineering', 'Python service engineering', 2, 'supporting'),
    ('conversation_memory', 'llm systems in production', 'LLM systems in production', 3, 'supporting'),
    ('llm_serving', 'llm systems in production', 'LLM systems in production', 4, 'fundamental'),
    ('llm_serving', 'python service engineering', 'Python service engineering', 3, 'supporting'),
    ('llm_serving', 'cost and reliability', 'Cost and reliability', 3, 'supporting'),
    ('streaming_responses', 'python service engineering', 'Python service engineering', 3, 'supporting'),
    ('streaming_responses', 'llm systems in production', 'LLM systems in production', 2, 'supporting'),
    ('latency_optimisation', 'cost and reliability', 'Cost and reliability', 5, 'fundamental'),
    ('token_cost_control', 'cost and reliability', 'Cost and reliability', 5, 'fundamental'),
    ('response_caching', 'cost and reliability', 'Cost and reliability', 4, 'fundamental'),
    ('retries_fallbacks', 'cost and reliability', 'Cost and reliability', 4, 'fundamental'),
    ('retries_fallbacks', 'python service engineering', 'Python service engineering', 3, 'supporting'),
    ('async_python_services', 'python service engineering', 'Python service engineering', 5, 'fundamental'),
    ('fastapi', 'python service engineering', 'Python service engineering', 3, 'supporting'),
    ('ai_tracing', 'cost and reliability', 'Cost and reliability', 4, 'fundamental'),
    ('ai_tracing', 'llm systems in production', 'LLM systems in production', 3, 'supporting'),
    ('model_fine_tuning', 'llm systems in production', 'LLM systems in production', 2, 'supporting'),
    ('model_fine_tuning', 'modelling and evaluation', 'Modelling and evaluation', 3, 'supporting'),
    ('prompt_injection_defence', 'llm systems in production', 'LLM systems in production', 4, 'fundamental'),
    ('output_guardrails', 'llm systems in production', 'LLM systems in production', 4, 'fundamental'),
    ('pii_redaction', 'llm systems in production', 'LLM systems in production', 3, 'supporting'),
    ('grounding_citations', 'retrieval and evaluation', 'Retrieval and evaluation', 4, 'fundamental'),
    ('grounding_citations', 'llm systems in production', 'LLM systems in production', 3, 'fundamental'),
    ('ai_fairness_testing', 'retrieval and evaluation', 'Retrieval and evaluation', 3, 'supporting'),
    ('human_in_the_loop', 'llm systems in production', 'LLM systems in production', 3, 'supporting'),
    ('human_in_the_loop', 'working with ai systems', 'Working with AI systems', 3, 'supporting'),
    ('explaining_ai_limits', 'working with ai systems', 'Working with AI systems', 4, 'fundamental')
  ) AS v(k, ck, c, i, r)
  WHERE EXISTS (SELECT 1 FROM "jobs"."catalogue_skill" s WHERE s.version = latest + 1 AND s.key = v.k)
    AND EXISTS (
      SELECT 1 FROM "jobs"."catalogue_job_type" t, unnest(t.starter_competencies) AS starter
      WHERE t.version = latest + 1 AND t.state <> 'archived' AND lower(regexp_replace(btrim(starter), '\s+', ' ', 'g')) = v.ck
    )
  ON CONFLICT DO NOTHING;
  wanted := 66;
  SELECT count(*) INTO linked FROM "jobs"."catalogue_skill_link" WHERE version = latest + 1;
  IF linked < wanted THEN
    RAISE NOTICE 'AIV-P1-558: % of % skill links skipped, their starter competency was renamed or archived.', wanted - linked, wanted;
  END IF;
  UPDATE "jobs"."catalogue_version"
  SET status = 'published', published_by = 'system:seed', published_at = now(),
    reason = 'The first skills catalogue: 45 AI and LLM engineering skills with aliases and links to competencies (AIV-P1-558)'
  WHERE version = latest + 1;
END $$;
