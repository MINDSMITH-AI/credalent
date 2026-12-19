-- Custom migration (drizzle-kit generate --custom), AIV-P1-683: publishes the next catalogue version, a copy of the latest
-- published one with the platform competencies (one per job type starter, 52 in the seed), each job type's default
-- competencies with weight, level and type, and 83 skills for the job types other than AI and LLM engineering, linked
-- to those competencies. Published versions never change (ADR-013 point 4), so this is a new version, built as a draft
-- and then published; jobs pinned to an earlier version are untouched.
-- A starter the seed does not know (a job type an operator added, or a renamed starter) still becomes a competency, with
-- generic level text on the proficiency framework for an operator to refine, and its job type gets equal weights, level 3
-- and mandatory, as Add a job seeded starters before. A job type whose starters all match the seed takes the seed's defaults.
-- Synthetic, generic text; public product names only. An open draft stops the migration, as in 0040; no platform audit row.
DO $$
DECLARE
  latest integer;
  v integer;
  tbl text;
  cols text;
  jt record;
  starter text;
  idx integer;
  n integer;
  covered boolean;
  ckey text;
  generic integer := 0;
BEGIN
  IF EXISTS (SELECT 1 FROM "jobs"."catalogue_version" WHERE status = 'draft') THEN
    RAISE EXCEPTION 'AIV-P1-683: publish or discard the open catalogue draft before this migration runs.';
  END IF;
  SELECT max(version) INTO latest FROM "jobs"."catalogue_version";
  v := latest + 1;
  INSERT INTO "jobs"."catalogue_version" ("version", "status", "created_by", "created_at")
  VALUES (v, 'draft', 'system:seed', now());
  FOREACH tbl IN ARRAY ARRAY['catalogue_family', 'catalogue_job_type', 'catalogue_region', 'catalogue_pack', 'catalogue_pack_competency',
      'catalogue_regional_hint', 'catalogue_skill', 'catalogue_skill_alias', 'catalogue_skill_link', 'catalogue_competency',
      'catalogue_job_type_competency'] LOOP
    SELECT string_agg(quote_ident(column_name), ', ') INTO cols FROM information_schema.columns
      WHERE table_schema = 'jobs' AND table_name = tbl AND column_name <> 'version';
    EXECUTE format('INSERT INTO jobs.%I (version, %s) SELECT $1, %s FROM jobs.%I WHERE version = $2', tbl, cols, cols, tbl)
      USING v, latest;
  END LOOP;

  INSERT INTO "jobs"."catalogue_competency" ("version", "key", "position", "name", "meaning", "evidence", "level_1", "level_2", "level_3", "level_4", "level_5", "indicators", "negative_indicators")
  SELECT v, x.k, x.p, x.n, x.m, x.e, x.l1, x.l2, x.l3, x.l4, x.l5, x.i, x.ni
  FROM (VALUES
    ('system_design_in_production', 0, 'System design in production', 'Designs services that stay correct and fast under real load.', 'Shipped services, design documents, architecture decision records.', 'Follows an existing design to build a small service part.', 'Designs a feature inside one service with clear interfaces.', 'Designs a service with data, failure and scale in mind.', 'Designs multi-service systems and weighs trade-offs in writing.', 'Sets design direction for several teams and solves novel scaling problems.', ARRAY['Design document names trade-offs and rejected options.', 'Service has run in production under real traffic.']::text[], ARRAY['Design only describes the happy path.', 'Cannot explain why the chosen approach was picked.']::text[]),
    ('code_quality_and_testing', 1, 'Code quality and testing', 'Writes readable code and proves it works with automated tests.', 'Pull requests, test suites, review comments, coverage trends.', 'Writes working code with a few tests when asked.', 'Writes clear code with unit tests for its own changes.', 'Keeps modules small, tested and easy for others to change.', 'Improves test strategy and reduces defects across a codebase.', 'Sets quality standards other teams adopt and tools they rely on.', ARRAY['Pull requests include tests that fail without the change.', 'Reviews give specific, useful feedback.']::text[], ARRAY['Tests only cover trivial cases.', 'Large changes land with no tests or review.']::text[]),
    ('reliability_and_operations', 2, 'Reliability and operations', 'Keeps software running well and fixes it quickly when it does not.', 'Runbooks, alerts, incident reviews, uptime and error-rate history.', 'Follows a runbook to check and restart a service.', 'Reads logs and metrics to find the cause of a simple fault.', 'Adds alerts and handles on-call incidents for its own service.', 'Reduces repeat incidents through design and operational changes.', 'Defines reliability practice for an organisation and handles novel failures.', ARRAY['Incident review lists causes and follow-up fixes done.', 'Service has alerts tied to user impact.']::text[], ARRAY['Incidents are fixed but never reviewed.', 'Cannot show how they detected a past failure.']::text[]),
    ('delivery_with_a_team', 3, 'Delivery with a team', 'Ships work with others on time and keeps everyone informed.', 'Delivered releases, ticket history, planning notes, team feedback.', 'Completes assigned tasks and asks for help when stuck.', 'Delivers small features on time and updates the team.', 'Plans and delivers a feature with others and handles dependencies.', 'Leads delivery across a team and unblocks others consistently.', 'Changes how several teams plan and deliver and resolves cross-team conflict.', ARRAY['Work is broken into small releases that ship.', 'Risks are raised early with a proposed action.']::text[], ARRAY['Work is described only as personal effort.', 'Deadlines slip with no early warning.']::text[]),
    ('test_automation_design', 4, 'Test automation design', 'Builds automated tests that are stable, readable and cheap to maintain.', 'Test repositories, page objects, flaky-test reports, run times.', 'Runs and edits existing automated tests.', 'Writes automated tests for simple flows from a test case.', 'Structures a suite with shared helpers, stable selectors and test data.', 'Cuts flakiness and run time and designs suites across several services.', 'Sets the automation approach for an organisation and builds reusable frameworks.', ARRAY['Suite has low flaky-test rate and clear naming.', 'Tests are layered across unit, API and UI.']::text[], ARRAY['Every test is a long UI script.', 'Failures are rerun until they pass.']::text[]),
    ('defect_finding_and_reporting', 5, 'Defect finding and reporting', 'Finds real defects and reports them so developers can fix them fast.', 'Bug reports, reproduction steps, defect trends, escaped-defect counts.', 'Reports obvious defects with basic steps.', 'Reports defects with clear steps, expected and actual results.', 'Finds edge-case defects and writes reports developers act on without questions.', 'Finds defect patterns, traces root causes and cuts escaped defects.', 'Shapes defect practice across teams and finds faults in novel, complex systems.', ARRAY['Reports include steps, environment and evidence.', 'Defects found before release are counted.']::text[], ARRAY['Reports say only that something does not work.', 'Cannot show a defect they found that mattered.']::text[]),
    ('ci_and_release_quality', 6, 'CI and release quality', 'Uses pipelines and checks so only tested changes reach users.', 'Pipeline configuration, quality gates, release records, rollback history.', 'Runs a pipeline and reads its results.', 'Adds test stages to an existing pipeline.', 'Builds pipelines with quality gates, reports and test environments.', 'Speeds up pipelines and links release decisions to quality data.', 'Defines release quality policy across teams and handles complex release problems.', ARRAY['Pipeline blocks a release on failing checks.', 'Release has a documented rollback.']::text[], ARRAY['Tests are run by hand before release.', 'Gates are skipped when the deadline is near.']::text[]),
    ('test_strategy_and_risk', 7, 'Test strategy and risk', 'Chooses what to test, how deeply, based on risk to users and the business.', 'Test plans, risk lists, coverage maps, release sign-off notes.', 'Follows a test plan written by someone else.', 'Writes a test plan for a small feature.', 'Ranks risks and chooses test types and depth for a release.', 'Sets strategy for a product area and adjusts it using defect data.', 'Sets test strategy for an organisation and handles novel, high-risk systems.', ARRAY['Plan links tests to named risks.', 'Strategy changed after defect data showed gaps.']::text[], ARRAY['Plan lists every feature with equal effort.', 'Risk is never mentioned.']::text[]),
    ('llm_systems_in_production', 8, 'LLM systems in production', 'Runs language-model features that stay useful and safe for real users.', 'Deployed LLM features, prompt versions, incident and quality logs.', 'Calls a model API with a simple prompt.', 'Builds a feature with structured output and basic error handling.', 'Runs an LLM feature in production with versioned prompts and monitoring.', 'Designs multi-step LLM systems with guardrails and rollback.', 'Sets practice for LLM delivery across teams and solves novel failure modes.', ARRAY['Prompts are versioned and changes are tested.', 'Feature has monitoring for bad outputs.']::text[], ARRAY['Prompts are edited live with no test.', 'Only a demo, never used by real users.']::text[]),
    ('retrieval_and_evaluation', 9, 'Retrieval and evaluation', 'Finds the right source text for a model and measures answer quality.', 'Retrieval code, evaluation sets, metric reports, error analyses.', 'Runs a given retrieval example.', 'Builds simple retrieval over a document set.', 'Tunes chunking, search and ranking using an evaluation set.', 'Builds evaluation pipelines and fixes failures found through error analysis.', 'Defines evaluation method for an organisation and handles novel retrieval problems.', ARRAY['Evaluation set exists with labelled cases.', 'Changes are shown to move a measured metric.']::text[], ARRAY['Quality is judged by a few examples.', 'No record of failed answers.']::text[]),
    ('python_service_engineering', 10, 'Python service engineering', 'Builds Python services that are typed, tested and ready to run in production.', 'Python repositories, API code, test suites, deployment files.', 'Writes short Python scripts.', 'Builds a small API with tests and typed functions.', 'Builds services with validation, async work, logging and tests.', 'Designs service structure, dependency and error handling for a team.', 'Sets Python standards across teams and solves complex performance problems.', ARRAY['Code uses type checks and automated tests.', 'Service has structured logs and health checks.']::text[], ARRAY['Scripts are copied between projects.', 'No tests or types in the service.']::text[]),
    ('cost_and_reliability', 11, 'Cost and reliability', 'Keeps AI features affordable, fast and dependable.', 'Token and cost reports, latency charts, retry and fallback code.', 'Knows that model calls cost money and can fail.', 'Tracks token use and adds retries to a feature.', 'Sets budgets, caching and fallbacks and monitors latency.', 'Cuts cost and failures across features using measured data.', 'Defines cost and reliability policy for an organisation and handles novel limits.', ARRAY['Cost per request is measured and tracked.', 'Fallback path exists for model failure.']::text[], ARRAY['Cost is only seen on the monthly bill.', 'No plan for provider outage.']::text[]),
    ('customer_problem_discovery', 12, 'Customer problem discovery', 'Finds out what the customer needs and what blocks them.', 'Discovery notes, problem statements, customer sessions, scoping documents.', 'Takes notes in customer calls.', 'Asks follow-up questions and records the customer problem.', 'Runs discovery sessions and writes a clear problem statement.', 'Finds hidden constraints and shapes the scope with the customer.', 'Sets discovery practice across the team and handles complex, unclear customer problems.', ARRAY['Problem statement is agreed with the customer.', 'Scope notes list constraints found in discovery.']::text[], ARRAY['Starts building before asking the problem.', 'Notes record only what the customer asked for.']::text[]),
    ('shipping_in_the_customer_environment', 13, 'Shipping in the customer environment', 'Delivers working software inside the customer''s systems and limits.', 'Deployment records, install notes, customer environment constraints.', 'Follows steps to deploy in a prepared environment.', 'Deploys to a customer environment with help and fixes simple issues.', 'Ships to restricted environments and handles access, network and data limits.', 'Ships repeatedly with little help and builds reusable deployment kits.', 'Defines how the team ships into customer environments and solves novel blockers.', ARRAY['Deployment worked inside real customer limits.', 'Install steps are written and repeatable.']::text[], ARRAY['Works only on own machine.', 'Blocked issues are passed on without a workaround.']::text[]),
    ('integration_engineering', 14, 'Integration engineering', 'Connects the product to customer systems through APIs, files and events.', 'Integration code, data mappings, API logs, test results.', 'Calls a documented API.', 'Builds a simple integration with error handling.', 'Builds integrations with authentication, retries and data mapping.', 'Designs integration patterns that survive changes and bad data.', 'Defines integration approach across customers and solves novel system conflicts.', ARRAY['Integration handles failed calls and bad data.', 'Data mappings are documented and tested.']::text[], ARRAY['Integration breaks with any API change.', 'Errors are ignored.']::text[]),
    ('working_with_ai_systems', 15, 'Working with AI systems', 'Uses AI components well and knows where they fail.', 'Prompts, evaluation notes, AI features built for customers.', 'Uses AI tools for simple tasks.', 'Builds a customer feature using a model API.', 'Chooses where AI fits and checks its output against known cases.', 'Builds dependable AI workflows and explains limits to customers.', 'Sets AI delivery practice across customers and solves novel AI problems.', ARRAY['Output is checked against test cases.', 'Customer is told what the system cannot do.']::text[], ARRAY['AI output is shipped without checks.', 'Limits are never explained.']::text[]),
    ('problem_framing', 16, 'Problem framing', 'Turns a business question into a data problem that can be solved and measured.', 'Problem briefs, metric definitions, scoping notes.', 'Understands a given problem statement.', 'Restates a business question as a data task with a metric.', 'Frames problems with success measures, data needs and limits.', 'Challenges poor framing and sets the right goal with stakeholders.', 'Shapes problem selection for an organisation and frames novel, unclear problems.', ARRAY['Brief states the metric and why it matters.', 'Alternatives to a model are considered.']::text[], ARRAY['Starts with a model before the goal.', 'Success is not measurable.']::text[]),
    ('modelling_and_evaluation', 17, 'Modelling and evaluation', 'Builds models and shows honestly how well they work.', 'Notebooks, model code, evaluation reports, baseline comparisons.', 'Trains a model from a tutorial.', 'Trains and compares models against a simple baseline.', 'Selects features, tunes models and reports results on held-out data.', 'Diagnoses model errors and improves results through measured steps.', 'Sets modelling standards across teams and solves novel modelling problems.', ARRAY['Results are compared with a baseline on unseen data.', 'Errors are analysed by segment.']::text[], ARRAY['Reports only training accuracy.', 'No baseline to compare against.']::text[]),
    ('data_quality_and_pipelines', 18, 'Data quality and pipelines', 'Prepares reliable data and keeps the flow of it running.', 'Pipeline code, data tests, quality checks, lineage notes.', 'Cleans a small dataset by hand.', 'Writes a repeatable script to clean and load data.', 'Builds pipelines with tests, monitoring and clear ownership.', 'Designs pipelines that scale and catch bad data early.', 'Defines data platform practice across teams and solves novel data problems.', ARRAY['Pipeline has automated data checks.', 'Data owners and sources are documented.']::text[], ARRAY['Cleaning is done by hand each time.', 'Bad data found only by users.']::text[]),
    ('experimentation', 19, 'Experimentation', 'Tests ideas with controlled experiments and reads the results correctly.', 'Experiment plans, result write-ups, decisions made from tests.', 'Knows what a control group is.', 'Runs a simple A/B test with a given plan.', 'Designs tests with sample size, metrics and guardrails.', 'Handles complex tests and advises teams on valid conclusions.', 'Sets experiment practice for an organisation and solves novel design problems.', ARRAY['Plan states hypothesis and sample size before launch.', 'Decision followed the test result.']::text[], ARRAY['Stops tests when the number looks good.', 'No record of what was decided.']::text[]),
    ('infrastructure_as_code', 20, 'Infrastructure as code', 'Defines and changes infrastructure through reviewed, versioned code.', 'Terraform or Bicep repositories, plans, module code, review history.', 'Runs existing infrastructure code.', 'Writes simple resources with variables and state.', 'Builds reusable modules with tests and reviewed pipelines.', 'Designs environment layouts and safe change flows across teams.', 'Sets infrastructure standards for an organisation and solves novel scale problems.', ARRAY['Changes go through plan, review and apply.', 'Modules are reused across environments.']::text[], ARRAY['Resources are changed by hand in the console.', 'State files are shared by copy.']::text[]),
    ('incident_response', 21, 'Incident response', 'Detects, handles and learns from production incidents.', 'Incident timelines, review documents, alert history, on-call records.', 'Follows steps to escalate an incident.', 'Handles a simple incident with a runbook.', 'Leads incidents, communicates status and restores service.', 'Improves detection and recovery and runs blameless reviews.', 'Defines incident practice for an organisation and handles novel outages.', ARRAY['Review lists causes and completed follow-ups.', 'Time to restore is tracked.']::text[], ARRAY['Same incident repeats with no change.', 'Reviews assign blame.']::text[]),
    ('observability', 22, 'Observability', 'Makes system behaviour visible through logs, metrics and traces.', 'Dashboards, alert rules, trace setup, service-level objectives.', 'Reads a given dashboard.', 'Adds logs and basic metrics to a service.', 'Builds dashboards, alerts and traces tied to user impact.', 'Defines service objectives and cuts alert noise.', 'Sets observability standards across teams and solves novel diagnosis problems.', ARRAY['Alerts are tied to service objectives.', 'Traces connect a request across services.']::text[], ARRAY['Alerts fire all day and are ignored.', 'Only server health is monitored.']::text[]),
    ('automation_and_tooling', 23, 'Automation and tooling', 'Replaces repeated manual work with dependable scripts and tools.', 'Scripts, internal tools, pipeline code, hours saved.', 'Runs existing scripts.', 'Writes small scripts for repeated tasks.', 'Builds tested tools others use daily.', 'Designs self-service platforms that remove whole task classes.', 'Sets automation direction for an organisation and builds widely adopted platforms.', ARRAY['Tools are documented and used by others.', 'Time saved is measured.']::text[], ARRAY['Scripts only work on one machine.', 'Manual steps remain in every release.']::text[]),
    ('discovery_to_decision', 24, 'Discovery to decision', 'Learns what users need and turns it into clear product choices.', 'Research notes, decision records, problem briefs, product specifications.', 'Collects feedback as asked.', 'Runs interviews and summarises themes.', 'Combines research and data to recommend a clear choice.', 'Resolves conflicting evidence and drives decisions across teams.', 'Shapes product direction for an organisation and decides under deep uncertainty.', ARRAY['Decision record cites research and data.', 'Rejected options are written down.']::text[], ARRAY['Decisions rest on opinion only.', 'Research is collected but never used.']::text[]),
    ('outcomes_with_metrics', 25, 'Outcomes with metrics', 'Sets goals as measurable outcomes and checks whether they were met.', 'Metric definitions, dashboards, goal reviews, post-launch reports.', 'Reads a product metric.', 'Tracks metrics for a feature after launch.', 'Sets outcome goals and reviews results with the team.', 'Links team metrics to business results and adjusts the plan.', 'Defines the metric system for an organisation and handles hard-to-measure goals.', ARRAY['Goal states a metric, baseline and target.', 'Post-launch review compares result with target.']::text[], ARRAY['Success is counted as features shipped.', 'Metrics are chosen after the result.']::text[]),
    ('prioritisation', 26, 'Prioritisation', 'Chooses what to do first and what to leave out, with clear reasons.', 'Roadmaps, ranked backlogs, trade-off notes, stakeholder updates.', 'Orders tasks as directed.', 'Ranks a backlog using a simple framework.', 'Weighs value, cost and risk and explains choices to stakeholders.', 'Resolves competing priorities across teams.', 'Sets prioritisation practice for an organisation and decides across large portfolios.', ARRAY['Ranking shows its criteria.', 'Items were cut and the reason was shared.']::text[], ARRAY['Everything is top priority.', 'Priorities change with the last request.']::text[]),
    ('working_with_engineering_and_design', 27, 'Working with engineering and design', 'Builds products with engineers and designers through clear requirements and trust.', 'Specifications, planning notes, team retrospectives, launch records.', 'Attends team meetings and takes notes.', 'Writes clear tickets and answers questions quickly.', 'Shapes solutions together with engineers and designers.', 'Resolves team conflicts and improves how teams plan and ship.', 'Changes ways of working across teams and leads complex cross-team launches.', ARRAY['Specifications include goals and edge cases.', 'Engineers and designers shaped the solution.']::text[], ARRAY['Hands over finished solutions without discussion.', 'Scope changes late with no reason.']::text[]),
    ('interaction_design_craft', 28, 'Interaction design craft', 'Designs screens and flows people can use without help.', 'Flow diagrams, screens, design files, usability results.', 'Applies a given layout.', 'Designs a screen with clear states and standard patterns.', 'Designs complete flows with error, empty and edge states.', 'Solves complex flows and explains choices with user evidence.', 'Defines interaction standards for an organisation and solves novel interaction problems.', ARRAY['Flows include empty, error and loading states.', 'Choices are explained with user evidence.']::text[], ARRAY['Only the ideal screen is designed.', 'Choices are explained by taste.']::text[]),
    ('research_to_decisions', 29, 'Research to decisions', 'Uses research to change what gets built.', 'Research plans, findings, design changes that cite them.', 'Takes notes in research sessions.', 'Runs a test and reports findings.', 'Plans studies and turns findings into design changes.', 'Chooses methods that fit the question and persuades the team.', 'Sets research practice across teams and answers novel, ambiguous questions.', ARRAY['Design change cites a research finding.', 'Research question is stated before the study.']::text[], ARRAY['Research is done after design is final.', 'Findings are a list of quotes.']::text[]),
    ('design_systems', 30, 'Design systems', 'Builds and keeps shared components, tokens and rules that teams reuse.', 'Component libraries, token files, usage guidelines, adoption data.', 'Uses components from a library.', 'Applies tokens and requests missing components.', 'Builds components with states, tokens and guidance.', 'Maintains a system and manages contributions from several teams.', 'Defines system strategy across products and solves novel scale problems.', ARRAY['Components have documented states and usage.', 'Other teams use the system.']::text[], ARRAY['Every screen has custom styles.', 'Components exist with no guidance.']::text[]),
    ('prototyping', 31, 'Prototyping', 'Makes testable prototypes quickly to learn before building.', 'Clickable prototypes, test sessions, iteration history.', 'Clicks through a given prototype.', 'Builds a linked prototype of a simple flow.', 'Builds realistic prototypes and tests them with users.', 'Chooses the right fidelity and iterates fast on feedback.', 'Sets prototyping practice across teams and prototypes novel interactions.', ARRAY['Prototype was tested with real users.', 'Changes follow test findings.']::text[], ARRAY['Prototype is polished but never tested.', 'Only one version exists.']::text[]),
    ('closing_sales', 32, 'Closing sales', 'Moves a qualified deal to a signed contract.', 'Closed deals, win rates, deal notes, contract values.', 'Supports a deal under guidance.', 'Closes small deals with a given process.', 'Closes deals of average size and handles buying steps.', 'Closes large, complex deals with several decision makers.', 'Closes strategic deals and shapes closing practice for the team.', ARRAY['Closed deals show size and cycle length.', 'Next step is agreed at every call.']::text[], ARRAY['Deals stall with no next step.', 'Claims of wins have no deal detail.']::text[]),
    ('prospecting_and_pipeline', 33, 'Prospecting and pipeline', 'Finds new buyers and keeps a healthy pipeline of qualified deals.', 'Pipeline reports, outreach logs, meetings booked, conversion rates.', 'Follows a call list.', 'Contacts leads and books meetings.', 'Builds own pipeline with a clear target and conversion data.', 'Opens new segments and improves outreach methods.', 'Defines prospecting strategy for a region or team and builds new markets.', ARRAY['Pipeline shows source and conversion rates.', 'Outreach is adapted to each buyer.']::text[], ARRAY['Pipeline is full of stale deals.', 'One mass message for everyone.']::text[]),
    ('client_relationships', 34, 'Client relationships', 'Builds trust so clients stay, expand and refer others.', 'Renewal records, account plans, client feedback, referrals.', 'Responds to client questions.', 'Keeps regular contact and solves simple issues.', 'Manages an account plan and builds trust with several contacts.', 'Grows key accounts and resolves serious client problems.', 'Builds executive relationships and shapes client practice across the team.', ARRAY['Account plan names contacts and goals.', 'Renewals or referrals are on record.']::text[], ARRAY['Contact only happens at renewal.', 'Client problems are passed on.']::text[]),
    ('negotiation', 35, 'Negotiation', 'Reaches agreements that hold, protecting value for both sides.', 'Deal terms, discount records, concession notes, signed agreements.', 'Quotes the standard price.', 'Handles simple price questions within set limits.', 'Plans a negotiation, trades concessions and holds margin.', 'Negotiates complex terms with several parties.', 'Negotiates strategic agreements and coaches others in negotiation.', ARRAY['Concessions were traded for something in return.', 'Terms and limits were agreed before the call.']::text[], ARRAY['Discounts are given to speed up closing.', 'No plan before the negotiation.']::text[]),
    ('clear_task_documentation', 36, 'Clear task documentation', 'Writes steps and guidance that people can follow without help.', 'Published guides, tutorials, user feedback, edit history.', 'Writes short, correct steps from notes.', 'Writes complete task guides with clear titles and steps.', 'Writes guides that are tested, consistent and easy to scan.', 'Improves documentation sets using reader feedback and data.', 'Sets writing standards across teams and writes for novel, complex products.', ARRAY['Steps were tested by following them.', 'Guides use consistent terms and structure.']::text[], ARRAY['Steps skip actions a user must take.', 'Text describes features, not tasks.']::text[]),
    ('understanding_the_product', 37, 'Understanding the product', 'Learns how the product works well enough to explain it correctly.', 'Product notes, tested examples, questions to engineers, accurate guides.', 'Describes basic product features.', 'Uses the product to write accurate guidance.', 'Understands workflows and edge cases and checks them in the product.', 'Explains technical detail accurately to different readers.', 'Becomes the product expert who spots gaps and shapes how it is explained.', ARRAY['Guide was written after using the product.', 'Errors found in product behaviour were reported.']::text[], ARRAY['Copies text from specifications.', 'Examples were never run.']::text[]),
    ('information_structure', 38, 'Information structure', 'Organises content so readers find what they need fast.', 'Content maps, navigation, search data, page structure.', 'Follows a given page template.', 'Organises a short guide with headings and lists.', 'Organises a documentation set with clear navigation and links.', 'Redesigns structure using search and reader data.', 'Defines information architecture across products and handles novel content types.', ARRAY['Content has clear hierarchy and navigation.', 'Structure changed after search data.']::text[], ARRAY['Pages are long with no headings.', 'Same topic appears in many places.']::text[]),
    ('working_from_tickets_and_feedback', 39, 'Working from tickets and feedback', 'Turns support tickets and user feedback into better content and answers.', 'Ticket history, response notes, documentation updates from feedback.', 'Answers a ticket from a template.', 'Answers tickets clearly and updates a guide when asked.', 'Spots repeat questions and updates documentation to prevent them.', 'Uses ticket trends to prioritise content and product fixes.', 'Sets feedback practice across teams and turns patterns into lasting change.', ARRAY['Guide update cites the ticket that caused it.', 'Repeat questions went down.']::text[], ARRAY['Same question is answered again and again.', 'Feedback is logged but not acted on.']::text[]),
    ('grow_and_lead_engineering_teams', 40, 'Grow and lead engineering teams', 'Builds teams that work well together and grow in skill and scope.', 'Team structure, one-to-one notes, team survey results, retention record.', 'Supports a team lead in daily work.', 'Leads a small team with regular one-to-ones.', 'Leads a team to steady results and handles team conflict.', 'Leads several teams and grows other leads.', 'Shapes engineering culture across an organisation and leads through major change.', ARRAY['Team results hold after the leader steps back.', 'Engineers name clear goals and growth paths.']::text[], ARRAY['Team depends on the leader for every decision.', 'Good people leave and reasons are unknown.']::text[]),
    ('run_reliable_delivery', 41, 'Run reliable delivery', 'Gets planned work shipped predictably and keeps quality steady.', 'Delivery history, release records, incident trends, planning documents.', 'Tracks tasks and reports status.', 'Plans a sprint and flags risks.', 'Delivers team goals on time with steady quality.', 'Improves delivery across teams and cuts rework and incidents.', 'Sets delivery practice for an organisation and recovers failing programmes.', ARRAY['Plans hit dates and misses are explained early.', 'Delivery measures are tracked over time.']::text[], ARRAY['Dates are promised without engineer input.', 'Quality problems are fixed only after release.']::text[]),
    ('hire_and_develop_engineers', 42, 'Hire and develop engineers', 'Finds good engineers and helps them improve.', 'Hiring plans, interview guides, feedback records, promotions and growth plans.', 'Joins interviews as a note taker.', 'Interviews candidates with a set guide.', 'Runs hiring and gives clear feedback and growth plans.', 'Builds hiring methods and develops senior engineers.', 'Shapes hiring and career paths across an organisation.', ARRAY['Hiring follows written, job-related criteria.', 'Engineers have growth plans that were followed up.']::text[], ARRAY['Hiring decisions rest on gut feeling.', 'Feedback is given only at yearly review.']::text[]),
    ('partner_with_product', 43, 'Partner with product', 'Works with product to decide what to build and when.', 'Planning notes, joint roadmaps, trade-off decisions, shared metrics.', 'Shares team estimates when asked.', 'Joins planning and raises technical limits.', 'Agrees scope and trade-offs with product and keeps commitments.', 'Shapes roadmaps with product and resolves disagreements.', 'Builds a shared product and engineering approach across an organisation.', ARRAY['Trade-offs were agreed with product in writing.', 'Technical limits were raised before planning.']::text[], ARRAY['Engineering and product blame each other.', 'Scope is accepted with no discussion.']::text[]),
    ('own_and_order_the_backlog', 44, 'Own and order the backlog', 'Keeps a clear, ranked list of work for the team.', 'Backlog history, ranking criteria, item quality, sprint contents.', 'Adds items to a backlog.', 'Keeps a backlog current and ranked.', 'Orders work by value and explains the order.', 'Manages several backlogs and resolves conflicts between them.', 'Sets backlog practice across teams and handles complex product portfolios.', ARRAY['Top items are ready and ranked with reasons.', 'Old items are removed or closed.']::text[], ARRAY['Backlog has hundreds of stale items.', 'Order changes with the loudest request.']::text[]),
    ('write_testable_acceptance_criteria', 45, 'Write testable acceptance criteria', 'Writes criteria a tester can check as pass or fail.', 'Stories with criteria, examples, test links, defect counts.', 'Writes a simple story.', 'Writes criteria for a story with an example.', 'Writes concrete scenarios covering errors and limits.', 'Coaches the team and cuts misunderstandings through criteria.', 'Sets criteria standards across teams for complex products.', ARRAY['Each criterion can be checked as pass or fail.', 'Examples cover error and edge cases.']::text[], ARRAY['Criteria say the feature should work well.', 'Criteria are written after the work is done.']::text[]),
    ('run_refinement_and_reviews', 46, 'Run refinement and reviews', 'Prepares work with the team and shows progress to stakeholders.', 'Refinement notes, review records, stakeholder feedback, changed items.', 'Attends refinement and reviews.', 'Runs a refinement session with a prepared list.', 'Runs refinement and reviews that produce clear decisions.', 'Improves meeting format and draws useful feedback.', 'Sets ceremony practice across teams and handles hard stakeholder reviews.', ARRAY['Items are estimated and ready before sprint.', 'Review feedback changed the backlog.']::text[], ARRAY['Sessions are long with no decisions.', 'Reviews show slides, not working software.']::text[]),
    ('plan_releases_with_stakeholders', 47, 'Plan releases with stakeholders', 'Agrees release scope and dates with everyone affected.', 'Release plans, stakeholder updates, scope changes, launch outcomes.', 'Shares a release date.', 'Plans a simple release and tells stakeholders.', 'Plans releases with dependencies and communicates changes.', 'Plans complex releases and settles conflicts on scope.', 'Sets release planning for an organisation and leads high-risk launches.', ARRAY['Plan lists dependencies and owners.', 'Stakeholders were told early of changes.']::text[], ARRAY['Release dates are promised without the team.', 'Stakeholders hear of delays on release day.']::text[]),
    ('set_product_strategy', 48, 'Set product strategy', 'Decides where the product is going and why.', 'Strategy documents, market analysis, investment choices, results over time.', 'Describes the current strategy.', 'Contributes analysis to a strategy.', 'Writes a clear strategy for a product line.', 'Sets strategy across product lines and revises it with evidence.', 'Sets company-level strategy and shapes new markets.', ARRAY['Strategy states choices and what is left out.', 'Strategy was revised after results.']::text[], ARRAY['Strategy is a list of features.', 'No evidence behind the direction.']::text[]),
    ('lead_and_grow_a_product_organisation', 49, 'Lead and grow a product organisation', 'Builds product teams and the leaders who run them.', 'Organisation design, hiring record, leader growth, team results.', 'Supports a product team.', 'Manages a small product team.', 'Builds and leads a product team with clear goals.', 'Leads several teams and grows product leaders.', 'Shapes product organisation and culture at company scale.', ARRAY['Leaders in the team were promoted or grew.', 'Team goals link to company goals.']::text[], ARRAY['All decisions go through one person.', 'Roles overlap with no clear owner.']::text[]),
    ('report_to_the_board', 50, 'Report to the board', 'Shows the board an honest view of results, risks and plans.', 'Board papers, metrics packs, decision records, follow-up actions.', 'Prepares data for a report.', 'Writes a clear update for senior leaders.', 'Presents results, risks and plans to the board.', 'Handles hard questions and wins decisions.', 'Builds trust with the board over years and guides strategic choices.', ARRAY['Report states results against targets and risks.', 'Board decisions and actions are on record.']::text[], ARRAY['Only good news is shown.', 'Numbers have no source.']::text[]),
    ('set_and_track_okrs_with_the_business', 51, 'Set and track OKRs with the business', 'Agrees measurable goals with the business and follows them through.', 'OKR documents, review notes, progress charts, goal changes.', 'Knows what OKRs are.', 'Writes key results for a team.', 'Sets OKRs with the business and reviews them regularly.', 'Links OKRs across teams and acts on misses.', 'Sets the goal system for an organisation and aligns many teams.', ARRAY['Key results have a number, baseline and owner.', 'Reviews led to changed plans.']::text[], ARRAY['Goals are tasks, not outcomes.', 'Goals are set and never reviewed.']::text[])
  ) AS x(k, p, n, m, e, l1, l2, l3, l4, l5, i, ni)
  ON CONFLICT DO NOTHING;

  CREATE TEMP TABLE seed_default (job_type text, name_key text, weight integer, level integer, type text) ON COMMIT DROP;
  INSERT INTO seed_default VALUES
    ('software_engineering', 'system design in production', 30, 4, 'mandatory'),
    ('software_engineering', 'code quality and testing', 25, 4, 'mandatory'),
    ('software_engineering', 'reliability and operations', 25, 3, 'desirable'),
    ('software_engineering', 'delivery with a team', 20, 3, 'desirable'),
    ('qa_test_automation', 'test automation design', 30, 4, 'mandatory'),
    ('qa_test_automation', 'defect finding and reporting', 30, 4, 'mandatory'),
    ('qa_test_automation', 'ci and release quality', 20, 3, 'desirable'),
    ('qa_test_automation', 'test strategy and risk', 20, 3, 'desirable'),
    ('ai_llm_engineering', 'llm systems in production', 30, 4, 'mandatory'),
    ('ai_llm_engineering', 'retrieval and evaluation', 25, 4, 'mandatory'),
    ('ai_llm_engineering', 'python service engineering', 25, 3, 'mandatory'),
    ('ai_llm_engineering', 'cost and reliability', 20, 3, 'desirable'),
    ('forward_deployed_engineering', 'customer problem discovery', 30, 4, 'mandatory'),
    ('forward_deployed_engineering', 'shipping in the customer environment', 30, 4, 'mandatory'),
    ('forward_deployed_engineering', 'integration engineering', 25, 3, 'mandatory'),
    ('forward_deployed_engineering', 'working with ai systems', 15, 3, 'desirable'),
    ('data_ml', 'problem framing', 25, 4, 'mandatory'),
    ('data_ml', 'modelling and evaluation', 35, 4, 'mandatory'),
    ('data_ml', 'data quality and pipelines', 25, 3, 'desirable'),
    ('data_ml', 'experimentation', 15, 3, 'desirable'),
    ('devops_sre', 'infrastructure as code', 30, 4, 'mandatory'),
    ('devops_sre', 'incident response', 30, 4, 'mandatory'),
    ('devops_sre', 'observability', 25, 3, 'desirable'),
    ('devops_sre', 'automation and tooling', 15, 3, 'desirable'),
    ('product_management', 'discovery to decision', 30, 4, 'mandatory'),
    ('product_management', 'outcomes with metrics', 25, 4, 'mandatory'),
    ('product_management', 'prioritisation', 30, 4, 'mandatory'),
    ('product_management', 'working with engineering and design', 15, 3, 'desirable'),
    ('product_design', 'interaction design craft', 35, 4, 'mandatory'),
    ('product_design', 'research to decisions', 25, 4, 'mandatory'),
    ('product_design', 'design systems', 20, 3, 'desirable'),
    ('product_design', 'prototyping', 20, 3, 'desirable'),
    ('sales', 'closing sales', 35, 4, 'mandatory'),
    ('sales', 'prospecting and pipeline', 25, 4, 'mandatory'),
    ('sales', 'client relationships', 20, 3, 'desirable'),
    ('sales', 'negotiation', 20, 3, 'desirable'),
    ('technical_writing_support', 'clear task documentation', 35, 4, 'mandatory'),
    ('technical_writing_support', 'understanding the product', 20, 3, 'desirable'),
    ('technical_writing_support', 'information structure', 25, 3, 'mandatory'),
    ('technical_writing_support', 'working from tickets and feedback', 20, 3, 'desirable'),
    ('engineering_management', 'grow and lead engineering teams', 30, 4, 'mandatory'),
    ('engineering_management', 'run reliable delivery', 30, 4, 'mandatory'),
    ('engineering_management', 'hire and develop engineers', 20, 3, 'desirable'),
    ('engineering_management', 'partner with product', 20, 3, 'desirable'),
    ('product_owner', 'own and order the backlog', 30, 4, 'mandatory'),
    ('product_owner', 'write testable acceptance criteria', 30, 4, 'mandatory'),
    ('product_owner', 'run refinement and reviews', 20, 3, 'desirable'),
    ('product_owner', 'plan releases with stakeholders', 20, 3, 'desirable'),
    ('product_technology_leadership', 'set product strategy', 35, 4, 'mandatory'),
    ('product_technology_leadership', 'lead and grow a product organisation', 25, 4, 'mandatory'),
    ('product_technology_leadership', 'report to the board', 20, 3, 'desirable'),
    ('product_technology_leadership', 'set and track okrs with the business', 20, 3, 'desirable');

  -- Each starter once (the first spelling of a name kept), so a repeated starter cannot break the weights.
  FOR jt IN SELECT t.key, t.evidence, ARRAY(
      SELECT u.s FROM unnest(t.starter_competencies) WITH ORDINALITY AS u(s, o)
      WHERE NOT EXISTS (SELECT 1 FROM unnest(t.starter_competencies) WITH ORDINALITY AS e(s, o)
        WHERE e.o < u.o AND lower(regexp_replace(btrim(e.s), '\s+', ' ', 'g')) = lower(regexp_replace(btrim(u.s), '\s+', ' ', 'g')))
      ORDER BY u.o) AS starter_competencies
    FROM "jobs"."catalogue_job_type" t WHERE t.version = v AND t.state <> 'archived' LOOP
    n := cardinality(jt.starter_competencies);
    SELECT count(*) = n AND n = (SELECT count(*) FROM seed_default d0 WHERE d0.job_type = jt.key) INTO covered
      FROM seed_default d, unnest(jt.starter_competencies) AS s
      WHERE d.job_type = jt.key AND d.name_key = lower(regexp_replace(btrim(s), '\s+', ' ', 'g'));
    idx := 0;
    FOREACH starter IN ARRAY jt.starter_competencies LOOP
      SELECT key INTO ckey FROM "jobs"."catalogue_competency"
        WHERE version = v AND lower(regexp_replace(btrim(name), '\s+', ' ', 'g')) = lower(regexp_replace(btrim(starter), '\s+', ' ', 'g'));
      IF ckey IS NULL THEN
        ckey := left(trim(both '_' from regexp_replace(lower(starter), '[^a-z0-9]+', '_', 'g')), 40);
        IF ckey !~ '^[a-z][a-z0-9_]{2,47}$' OR EXISTS (SELECT 1 FROM "jobs"."catalogue_competency" WHERE version = v AND key = ckey) THEN
          ckey := 'competency_' || substr(md5(starter), 1, 12);
        END IF;
        INSERT INTO "jobs"."catalogue_competency" ("version", "key", "position", "name", "meaning", "evidence", "level_1", "level_2", "level_3", "level_4", "level_5")
        VALUES (v, ckey, (SELECT coalesce(max(position), -1) + 1 FROM "jobs"."catalogue_competency" WHERE version = v),
          btrim(starter), btrim(starter) || ', shown in work a reviewer can inspect.', jt.evidence ->> 'en',
          'Understands the basics and contributes with close guidance.',
          'Applies common practice on well-scoped tasks with some support.',
          'Works independently and meets the expected standard.',
          'Leads the work end to end and raises its quality.',
          'Shapes practice beyond the team and solves new problems.');
        generic := generic + 1;
      END IF;
      INSERT INTO "jobs"."catalogue_job_type_competency" ("version", "job_type_key", "competency_key", "position", "weight_percent", "level_needed", "type")
      SELECT v, jt.key, ckey, idx,
        CASE WHEN covered THEN d.weight ELSE 100 / n + CASE WHEN idx = 0 THEN 100 % n ELSE 0 END END,
        CASE WHEN covered THEN d.level ELSE 3 END,
        CASE WHEN covered THEN d.type ELSE 'mandatory' END
      FROM (SELECT 1) AS one
      LEFT JOIN seed_default d ON d.job_type = jt.key AND d.name_key = lower(regexp_replace(btrim(starter), '\s+', ' ', 'g'))
      ON CONFLICT DO NOTHING;
      idx := idx + 1;
    END LOOP;
    -- The starters read as the competencies' names from now on, which a save keeps in step (and a rename matches).
    UPDATE "jobs"."catalogue_job_type" t SET starter_competencies = ARRAY(
        SELECT c.name FROM "jobs"."catalogue_job_type_competency" d
        JOIN "jobs"."catalogue_competency" c ON c.version = d.version AND c.key = d.competency_key
        WHERE d.version = v AND d.job_type_key = jt.key ORDER BY d.position)
      WHERE t.version = v AND t.key = jt.key;
  END LOOP;
  IF generic > 0 THEN
    RAISE NOTICE 'AIV-P1-683: % starters the seed does not know became competencies with generic level text.', generic;
  END IF;

  -- A key or name an operator already used keeps the operator's skill: the seed skips it and its aliases and links.
  INSERT INTO "jobs"."catalogue_skill" ("version", "key", "position", "name", "category", "description", "level_1", "level_2", "level_3", "level_4", "level_5")
  SELECT v, x.k, x.p + coalesce((SELECT max(position) + 1 FROM "jobs"."catalogue_skill" WHERE version = v), 0), x.n, x.c, x.d, x.l1, x.l2, x.l3, x.l4, x.l5
  FROM (VALUES
    ('typescript', 0, 'TypeScript', 'technical', 'Typed JavaScript for web and server code.', 'Writes simple typed functions.', 'Types small modules and fixes type errors.', 'Models domain data with unions and generics.', 'Designs typed APIs shared across packages.', 'Shapes typing standards for many teams.'),
    ('sql', 1, 'SQL', 'technical', 'Query language for reading and changing relational data.', 'Writes simple select queries.', 'Joins tables and filters and groups results.', 'Writes indexed queries and reads execution plans.', 'Designs schemas and tunes slow queries.', 'Solves hard data-model and performance problems.'),
    ('postgresql', 2, 'PostgreSQL', 'tool', 'Open-source relational database.', 'Connects and runs queries.', 'Creates tables, indexes and constraints.', 'Uses transactions, migrations and row-level security.', 'Tunes queries and plans backups and replicas.', 'Designs large databases and fixes hard faults.'),
    ('rest_api_design', 3, 'REST API design', 'method', 'Designing clear, stable HTTP interfaces.', 'Calls and reads a REST API.', 'Builds endpoints with correct methods and codes.', 'Designs versioned APIs with validation and errors.', 'Designs API rules used by many teams.', 'Sets API standards across an organisation.'),
    ('git', 4, 'Git', 'tool', 'Version control for code and documents.', 'Commits and pushes changes.', 'Uses branches and resolves simple conflicts.', 'Rebases, bisects and keeps history clean.', 'Defines branching and review flow for a team.', 'Fixes hard repository problems for others.'),
    ('docker', 5, 'Docker', 'tool', 'Container tool for packaging software.', 'Runs a container.', 'Writes a Dockerfile for a simple app.', 'Builds small, secure images with multi-stage builds.', 'Designs image and registry flow for a team.', 'Solves hard container and runtime problems.'),
    ('unit_testing', 6, 'Unit testing', 'method', 'Automated tests for small pieces of code.', 'Runs existing unit tests.', 'Writes tests for simple functions.', 'Uses mocks sparingly and tests edge cases.', 'Designs fast, reliable test suites.', 'Sets testing practice that many teams adopt.'),
    ('code_review', 7, 'Code review', 'method', 'Checking others'' changes for defects and clarity.', 'Reads changes and asks questions.', 'Finds defects and style issues.', 'Gives clear, kind feedback on design and risk.', 'Builds review habits across a team.', 'Shapes review practice across teams.'),
    ('microservices_architecture', 8, 'Microservices architecture', 'domain', 'Building systems from small, separately deployed services.', 'Describes what a service is.', 'Builds a service that calls another.', 'Splits services along clear boundaries.', 'Designs service communication and failure handling.', 'Designs large service landscapes and migrations.'),
    ('playwright', 9, 'Playwright', 'tool', 'Browser test automation framework.', 'Runs Playwright tests.', 'Writes tests with locators and assertions.', 'Builds fixtures, page objects and parallel runs.', 'Cuts flaky tests and builds shared test tools.', 'Designs test platforms used by many teams.'),
    ('selenium', 10, 'Selenium', 'tool', 'Browser automation library and grid.', 'Runs Selenium tests.', 'Writes tests with waits and locators.', 'Builds page objects and grid runs.', 'Stabilises large suites and parallel runs.', 'Designs and migrates large Selenium suites.'),
    ('api_testing', 11, 'API testing', 'method', 'Testing services directly through their interfaces.', 'Sends a request and checks the reply.', 'Writes tests for status codes and bodies.', 'Tests auth, errors and contracts.', 'Builds contract and data-driven suites.', 'Sets API test practice across services.'),
    ('test_case_design', 12, 'Test case design', 'method', 'Choosing test cases that find defects efficiently.', 'Writes test cases from steps given.', 'Writes cases with expected results.', 'Uses equivalence classes and boundary values.', 'Designs cases from risks and requirements.', 'Sets test design practice across teams.'),
    ('exploratory_testing', 13, 'Exploratory testing', 'method', 'Unscripted testing guided by learning and risk.', 'Tries a feature and reports issues.', 'Runs timed sessions with notes.', 'Uses charters and finds subtle defects.', 'Coaches others and links findings to risk.', 'Shapes exploratory practice across teams.'),
    ('performance_testing', 14, 'Performance testing', 'method', 'Measuring speed and stability under load.', 'Runs a given load test.', 'Writes a simple load script with k6.', 'Designs load profiles and reads results.', 'Finds bottlenecks with the team and sets targets.', 'Sets performance test practice for products.'),
    ('defect_tracking', 15, 'Defect tracking', 'tool', 'Recording and following defects in a tracker.', 'Logs a defect in a tracker.', 'Writes defects with steps and severity.', 'Triages and links defects to releases.', 'Reports trends and fixes the defect process.', 'Defines defect workflow across teams.'),
    ('test_data_management', 16, 'Test data management', 'method', 'Providing safe, repeatable data for tests.', 'Uses given test data.', 'Creates simple test data for a test.', 'Builds repeatable data setup and cleanup.', 'Designs data tools and masks sensitive data.', 'Sets test data policy across teams.'),
    ('risk_based_testing', 17, 'Risk-based testing', 'method', 'Directing test effort to the areas of highest risk.', 'Knows risk affects test effort.', 'Rates features by risk.', 'Plans test depth from risk ratings.', 'Adjusts plans from defect data.', 'Sets risk-based practice for an organisation.'),
    ('python', 18, 'Python', 'technical', 'General-purpose language for data, automation and services.', 'Writes simple scripts.', 'Writes functions, classes and tests.', 'Builds typed, tested packages.', 'Designs Python systems and tunes performance.', 'Shapes Python practice across teams.'),
    ('pandas', 19, 'pandas', 'framework', 'Python library for tabular data.', 'Loads and views a table.', 'Filters, groups and joins tables.', 'Writes clear, fast transformations.', 'Handles large data and memory limits.', 'Solves hard data-shaping problems.'),
    ('scikit_learn', 20, 'scikit-learn', 'framework', 'Python library for classical machine learning.', 'Fits a given model.', 'Trains and scores models with pipelines.', 'Tunes models with cross-validation.', 'Builds custom estimators and clean pipelines.', 'Designs model workflows for many teams.'),
    ('model_evaluation', 21, 'Model evaluation', 'method', 'Measuring how well a model works on unseen data.', 'Reads accuracy on a test set.', 'Chooses metrics that fit the goal.', 'Uses validation splits and error analysis.', 'Finds bias, drift and weak segments.', 'Sets evaluation practice for an organisation.'),
    ('feature_engineering', 22, 'Feature engineering', 'method', 'Turning raw data into model inputs.', 'Uses given features.', 'Builds simple derived features.', 'Builds features without leaking test data.', 'Designs feature sets and reusable stores.', 'Sets feature practice across models.'),
    ('data_pipelines', 23, 'Data pipelines', 'method', 'Moving and transforming data on a schedule.', 'Runs a given pipeline.', 'Writes a small extract and load job.', 'Builds tested, monitored pipelines.', 'Designs pipelines that recover from failure.', 'Defines data platform patterns for many teams.'),
    ('a_b_testing', 24, 'A/B testing', 'method', 'Comparing two versions to see which works better.', 'Knows what a control group is.', 'Runs a test from a plan.', 'Sizes tests and reads significance correctly.', 'Handles interference and many metrics.', 'Sets experiment standards for an organisation.'),
    ('statistical_analysis', 25, 'Statistical analysis', 'method', 'Using statistics to draw sound conclusions from data.', 'Calculates mean and spread.', 'Runs basic tests and reads p-values.', 'Chooses tests and states their limits.', 'Models complex data and checks assumptions.', 'Solves novel statistical problems.'),
    ('data_cleaning', 26, 'Data cleaning', 'method', 'Finding and fixing errors in data.', 'Removes obvious errors by hand.', 'Fixes missing and duplicate values.', 'Writes tested, repeatable cleaning steps.', 'Finds root causes and fixes them at source.', 'Sets data quality practice for teams.'),
    ('pytorch', 27, 'PyTorch', 'framework', 'Deep learning library for Python.', 'Runs a given training script.', 'Trains a small network.', 'Builds custom models and training loops.', 'Tunes training at scale and fixes instability.', 'Designs new model approaches.'),
    ('stakeholder_workshops', 28, 'Stakeholder workshops', 'method', 'Facilitating sessions to find needs and agree scope.', 'Joins workshops and takes notes.', 'Runs a short session with an agenda.', 'Facilitates mixed groups to reach decisions.', 'Handles conflict and gets agreed scope.', 'Shapes workshop practice across customers.'),
    ('systems_integration', 29, 'Systems integration', 'domain', 'Connecting separate systems into one working flow.', 'Follows an integration guide.', 'Connects two systems with a given method.', 'Builds flows with retries and mapping.', 'Designs integration patterns with monitoring.', 'Defines integration approach across customers.'),
    ('webhooks_and_events', 30, 'Webhooks and events', 'technical', 'Sending and receiving messages between systems as events happen.', 'Receives a webhook.', 'Handles events and checks signatures.', 'Handles retries, duplicates and order.', 'Designs event flows that survive failures.', 'Sets event design practice across teams.'),
    ('data_migration', 31, 'Data migration', 'method', 'Moving data between systems accurately.', 'Runs a given import.', 'Maps fields and loads small sets.', 'Plans migrations with checks and rollback.', 'Handles large, messy data with low downtime.', 'Sets migration practice across customers.'),
    ('oauth_and_single_sign_on', 32, 'OAuth and single sign-on', 'technical', 'Standard ways to sign users in and grant access.', 'Knows what a login token is.', 'Configures sign-in with a given provider.', 'Handles scopes, refresh and failures.', 'Designs access flows for customer systems.', 'Solves hard identity integration problems.'),
    ('production_troubleshooting', 33, 'Production troubleshooting', 'method', 'Finding the cause of faults in live systems.', 'Reads logs for an error.', 'Finds a simple cause from logs and metrics.', 'Forms and tests ideas about a fault.', 'Solves faults across several systems.', 'Solves rare faults and teaches the method.'),
    ('solution_demonstrations', 34, 'Solution demonstrations', 'behavioural', 'Showing a working solution to a customer clearly.', 'Follows a demo script.', 'Demonstrates a feature to a small group.', 'Tailors a demo to the customer problem.', 'Handles hard questions and wins agreement.', 'Shapes demo practice across the team.'),
    ('shell_scripting', 35, 'Shell scripting', 'technical', 'Automating tasks with command-line scripts.', 'Runs shell commands.', 'Writes short scripts with arguments.', 'Writes safe scripts with error handling.', 'Builds tested tools others depend on.', 'Sets scripting standards across teams.'),
    ('terraform', 36, 'Terraform', 'tool', 'Tool for defining infrastructure as code.', 'Runs plan and apply.', 'Writes simple resources with variables.', 'Builds tested, reusable modules.', 'Designs state, environments and safe changes.', 'Sets Terraform standards across teams.'),
    ('kubernetes', 37, 'Kubernetes', 'tool', 'System for running containers at scale.', 'Views pods and logs.', 'Deploys an app with manifests.', 'Configures probes, limits and scaling.', 'Designs clusters and rollout strategy.', 'Solves hard cluster and networking faults.'),
    ('continuous_integration', 38, 'Continuous integration', 'method', 'Building and testing every change automatically.', 'Reads pipeline results.', 'Writes a simple build pipeline.', 'Builds fast, cached pipelines with gates.', 'Designs pipelines for many services.', 'Sets pipeline standards across teams.'),
    ('linux_administration', 39, 'Linux administration', 'technical', 'Managing Linux servers and services.', 'Uses basic shell commands.', 'Manages users, services and logs.', 'Tunes systems and fixes network faults.', 'Hardens and automates fleets.', 'Solves rare kernel-level and system faults.'),
    ('prometheus', 40, 'Prometheus', 'tool', 'Open-source metrics collection and alerting.', 'Reads a Prometheus graph.', 'Adds metrics and a simple alert.', 'Writes queries and alert rules tied to impact.', 'Designs scaling and long-term storage.', 'Sets metrics standards across teams.'),
    ('distributed_tracing', 41, 'Distributed tracing', 'method', 'Following one request across many services.', 'Reads a trace.', 'Adds trace spans to a service.', 'Propagates context and finds slow steps.', 'Designs sampling and trace-based alerts.', 'Sets tracing practice across teams.'),
    ('incident_management', 42, 'Incident management', 'method', 'Coordinating people and steps to restore service.', 'Follows an escalation path.', 'Handles an incident with a runbook.', 'Leads incidents and updates stakeholders.', 'Improves response process and tooling.', 'Sets incident practice across an organisation.'),
    ('post_incident_review', 43, 'Post-incident review', 'method', 'Learning from outages without blame.', 'Joins a review.', 'Writes a timeline of events.', 'Finds contributing causes and follow-up actions.', 'Facilitates reviews and tracks fixes to done.', 'Sets review practice across teams.'),
    ('microsoft_azure', 44, 'Microsoft Azure', 'domain', 'Cloud platform for hosting software.', 'Finds resources in the portal.', 'Deploys a basic app service.', 'Designs networking, identity and storage.', 'Designs landing zones and cost controls.', 'Solves hard platform and region problems.'),
    ('ansible', 45, 'Ansible', 'tool', 'Tool for automating server configuration.', 'Runs a playbook.', 'Writes a simple playbook.', 'Builds roles with idempotent tasks.', 'Designs inventories and safe rollouts.', 'Sets configuration standards across teams.'),
    ('user_interviews', 46, 'User interviews', 'method', 'Talking to users to learn what they need.', 'Joins an interview as note taker.', 'Runs an interview from a guide.', 'Asks open questions and finds patterns.', 'Mixes interviews with data to guide decisions.', 'Sets research practice across teams.'),
    ('product_roadmapping', 47, 'Product roadmapping', 'method', 'Planning what to build over time and why.', 'Reads a roadmap.', 'Maintains a roadmap with dates.', 'Builds roadmaps tied to outcomes.', 'Aligns teams and leaders on a roadmap.', 'Sets roadmap practice for an organisation.'),
    ('prioritisation_frameworks', 48, 'Prioritisation frameworks', 'method', 'Scoring ideas by value, effort and risk.', 'Knows scores such as RICE.', 'Scores a backlog with a given framework.', 'Chooses a framework and explains the result.', 'Adapts methods and settles stakeholder debates.', 'Sets prioritisation method for an organisation.'),
    ('product_analytics', 49, 'Product analytics', 'method', 'Using usage data to understand behaviour.', 'Reads a dashboard.', 'Builds a simple funnel chart.', 'Defines events and analyses cohorts.', 'Finds causes behind trends and acts on them.', 'Sets analytics practice for products.'),
    ('product_requirements', 50, 'Product requirements', 'method', 'Writing what a product must do and why.', 'Writes simple tickets.', 'Writes requirements with acceptance criteria.', 'Writes specifications covering edge cases.', 'Aligns requirements across teams.', 'Sets requirement practice for an organisation.'),
    ('stakeholder_management', 51, 'Stakeholder management', 'behavioural', 'Keeping people informed and aligned on decisions.', 'Shares updates when asked.', 'Keeps regular updates with stakeholders.', 'Handles conflicting needs and gets decisions.', 'Builds trust with senior leaders.', 'Aligns many leaders on hard trade-offs.'),
    ('goal_setting_with_okrs', 52, 'Goal setting with OKRs', 'method', 'Setting objectives and measurable key results.', 'Knows what an OKR is.', 'Writes key results with numbers.', 'Sets and reviews OKRs with a team.', 'Links team OKRs to company goals.', 'Sets goal practice for an organisation.'),
    ('market_analysis', 53, 'Market analysis', 'method', 'Studying customers and competitors to find opportunity.', 'Collects market facts.', 'Compares competitors in a table.', 'Sizes a market and finds gaps.', 'Turns analysis into strategy options.', 'Shapes market strategy for an organisation.'),
    ('figma', 54, 'Figma', 'tool', 'Interface design and prototyping tool.', 'Opens and views a file.', 'Builds screens with frames and styles.', 'Builds components, variants and auto layout.', 'Structures libraries and files for teams.', 'Sets Figma practice across teams.'),
    ('wireframing', 55, 'Wireframing', 'method', 'Sketching layout and flow before visual design.', 'Sketches a simple layout.', 'Wireframes a screen with annotation.', 'Wireframes flows with states.', 'Explores options and chooses with evidence.', 'Sets wireframe practice across teams.'),
    ('usability_testing', 56, 'Usability testing', 'method', 'Watching people use a design to find problems.', 'Observes a session.', 'Runs a test from a script.', 'Plans tests and writes clear findings.', 'Mixes methods and drives design changes.', 'Sets testing practice across products.'),
    ('design_tokens', 57, 'Design tokens', 'technical', 'Named values for colour, spacing and type.', 'Uses given tokens.', 'Applies tokens in designs.', 'Builds token sets with modes such as dark.', 'Designs token structure for many products.', 'Sets token standards across an organisation.'),
    ('component_libraries', 58, 'Component libraries', 'method', 'Shared reusable interface parts with rules.', 'Uses library components.', 'Builds a component with variants.', 'Documents states, usage and accessibility.', 'Manages contributions and versions.', 'Sets library direction across products.'),
    ('wcag_accessibility', 59, 'WCAG accessibility', 'domain', 'Designing interfaces that everyone can use.', 'Knows contrast needs.', 'Checks contrast and focus order.', 'Designs for keyboard, screen reader and zoom.', 'Audits products and guides fixes.', 'Sets accessibility practice across teams.'),
    ('interactive_prototyping', 60, 'Interactive prototyping', 'method', 'Building clickable models to test ideas.', 'Links screens in a prototype.', 'Builds a flow with transitions.', 'Builds realistic prototypes with logic.', 'Chooses fidelity and tests fast.', 'Prototypes novel interactions.'),
    ('visual_hierarchy', 61, 'Visual hierarchy', 'method', 'Using size, space and contrast to guide attention.', 'Follows a style guide.', 'Uses type and spacing consistently.', 'Organises dense screens for clear reading.', 'Fixes complex layouts and explains choices.', 'Sets visual standards for an organisation.'),
    ('design_critique', 62, 'Design critique', 'method', 'Giving and taking structured feedback on designs.', 'Listens to feedback.', 'Gives specific feedback.', 'Runs critiques that reach decisions.', 'Builds critique culture across a team.', 'Sets critique practice across teams.'),
    ('crm_pipeline_management', 63, 'CRM pipeline management', 'tool', 'Tracking deals through stages in a CRM.', 'Updates deal stages.', 'Keeps a clean pipeline with next steps.', 'Forecasts from pipeline data.', 'Analyses conversion and improves stages.', 'Sets CRM process for a sales team.'),
    ('cold_outreach', 64, 'Cold outreach', 'method', 'Contacting new buyers by email, call or message.', 'Sends a template message.', 'Writes messages tailored to a buyer.', 'Runs sequences and tests copy.', 'Opens new segments with strong reply rates.', 'Sets outreach method for a team.'),
    ('discovery_calls', 65, 'Discovery calls', 'method', 'Asking questions to learn buyer needs.', 'Follows a call script.', 'Asks open questions and notes needs.', 'Finds pain, budget and decision process.', 'Links needs to value and wins agreement.', 'Coaches others in discovery.'),
    ('lead_qualification', 66, 'Lead qualification', 'method', 'Checking that a lead has need, budget and authority.', 'Uses a qualification checklist.', 'Qualifies leads with set criteria.', 'Adapts criteria and ends weak deals early.', 'Improves scoring from win data.', 'Sets qualification method for a team.'),
    ('contract_negotiation', 67, 'Contract negotiation', 'method', 'Agreeing price and terms that both sides accept.', 'Quotes standard terms.', 'Handles small price questions.', 'Plans trades and protects margin.', 'Handles legal and multi-party terms.', 'Negotiates strategic deals.'),
    ('sales_forecasting', 68, 'Sales forecasting', 'method', 'Predicting revenue from the pipeline.', 'Lists open deals.', 'Estimates deal values and dates.', 'Forecasts by stage with probability.', 'Checks forecast accuracy and adjusts.', 'Sets forecast method for an organisation.'),
    ('account_management', 69, 'Account management', 'method', 'Looking after existing clients to grow and keep them.', 'Answers client questions.', 'Keeps regular client contact.', 'Builds account plans and finds growth.', 'Manages key accounts and escalations.', 'Sets account practice for a team.'),
    ('objection_handling', 70, 'Objection handling', 'method', 'Responding to buyer doubts with facts and care.', 'Knows common objections.', 'Answers common objections.', 'Finds the real concern behind an objection.', 'Turns hard objections into agreement.', 'Coaches others in objection handling.'),
    ('proposal_writing', 71, 'Proposal writing', 'method', 'Writing offers that show value and clear terms.', 'Fills a proposal template.', 'Writes a clear proposal.', 'Writes proposals tied to buyer goals.', 'Writes complex proposals with several parties.', 'Sets proposal standards for a team.'),
    ('closing_techniques', 72, 'Closing techniques', 'method', 'Methods that move a buyer to a decision.', 'Asks for the order.', 'Uses a plain close at the right time.', 'Uses mutual plans and clear deadlines.', 'Closes complex deals with many parties.', 'Coaches closing across a team.'),
    ('technical_editing', 73, 'Technical editing', 'method', 'Improving accuracy, clarity and consistency of technical text.', 'Fixes spelling and grammar.', 'Edits for clarity and consistency.', 'Edits for accuracy against the product.', 'Edits large sets and coaches writers.', 'Sets editing practice across teams.'),
    ('plain_language_writing', 74, 'Plain language writing', 'method', 'Writing short, direct text that readers follow easily.', 'Writes short sentences.', 'Writes plain, active text.', 'Rewrites dense text for its reader.', 'Writes for varied readers and coaches others.', 'Sets language standards across teams.'),
    ('markdown', 75, 'Markdown', 'tool', 'Lightweight text format for documentation.', 'Writes headings and lists.', 'Writes tables, code blocks and links.', 'Uses extensions and templates.', 'Builds consistent doc templates for teams.', 'Sets format practice across teams.'),
    ('docs_as_code', 76, 'Docs-as-code', 'method', 'Keeping documentation in version control with reviews and builds.', 'Edits docs in a repository.', 'Submits doc changes by pull request.', 'Builds docs with checks in a pipeline.', 'Designs doc workflows for several teams.', 'Sets docs-as-code practice for an organisation.'),
    ('api_documentation', 77, 'API documentation', 'domain', 'Explaining how to use programming interfaces.', 'Copies endpoint details.', 'Documents endpoints with examples.', 'Writes guides, errors and tested samples.', 'Structures reference and guides for developers.', 'Sets API doc standards across products.'),
    ('information_architecture', 78, 'Information architecture', 'method', 'Grouping and labelling content so it can be found.', 'Follows a given outline.', 'Groups topics into clear sections.', 'Designs navigation from reader tasks.', 'Restructures sets using search data.', 'Sets architecture across products.'),
    ('knowledge_base_management', 79, 'Knowledge base management', 'method', 'Keeping help articles current and easy to find.', 'Updates an article.', 'Writes articles from common questions.', 'Reviews articles and retires old ones.', 'Uses metrics to improve coverage.', 'Sets knowledge practice for an organisation.'),
    ('support_ticket_analysis', 80, 'Support ticket analysis', 'method', 'Reading tickets for repeat problems and gaps.', 'Reads tickets as sent.', 'Tags tickets by topic.', 'Finds repeat issues and fixes the guide.', 'Uses trends to shape content and product.', 'Sets feedback practice across teams.'),
    ('tutorial_and_screencast_creation', 81, 'Tutorial and screencast creation', 'method', 'Making step-by-step lessons and short videos.', 'Follows a given script.', 'Writes a short tutorial.', 'Produces tested tutorials and recordings.', 'Plans learning paths from reader goals.', 'Sets tutorial standards for products.'),
    ('style_guides', 82, 'Style guides', 'method', 'Rules for wording, terms and format in documents.', 'Follows a style guide.', 'Applies and flags style issues.', 'Writes and updates a team style guide.', 'Builds guides with examples and checks.', 'Sets style standards across products.')
  ) AS x(k, p, n, c, d, l1, l2, l3, l4, l5)
  WHERE NOT EXISTS (SELECT 1 FROM "jobs"."catalogue_skill" s WHERE s.version = v AND (s.key = x.k OR lower(s.name) = lower(x.n)))
  ON CONFLICT DO NOTHING;
  INSERT INTO "jobs"."catalogue_skill_alias" ("version", "skill_key", "normalised", "alias")
  SELECT v, x.k, x.nm, x.a FROM (VALUES
    ('typescript', 'ts', 'TS'),
    ('sql', 'structured query language', 'Structured Query Language'),
    ('postgresql', 'postgres', 'Postgres'),
    ('rest_api_design', 'http api design', 'HTTP API design'),
    ('docker', 'containers', 'Containers'),
    ('code_review', 'peer review', 'Peer review'),
    ('microservices_architecture', 'service oriented design', 'Service-oriented design'),
    ('selenium', 'selenium webdriver', 'Selenium WebDriver'),
    ('test_case_design', 'test design techniques', 'Test design techniques'),
    ('performance_testing', 'load testing', 'Load testing'),
    ('performance_testing', 'k6', 'k6'),
    ('defect_tracking', 'bug tracking', 'Bug tracking'),
    ('defect_tracking', 'jira', 'Jira'),
    ('python', 'py', 'py'),
    ('scikit_learn', 'sklearn', 'sklearn'),
    ('model_evaluation', 'machine learning evaluation', 'Machine learning evaluation'),
    ('data_pipelines', 'etl', 'ETL'),
    ('data_pipelines', 'apache airflow', 'Apache Airflow'),
    ('a_b_testing', 'split testing', 'Split testing'),
    ('statistical_analysis', 'statistics', 'Statistics'),
    ('data_cleaning', 'data wrangling', 'Data wrangling'),
    ('stakeholder_workshops', 'discovery workshops', 'Discovery workshops'),
    ('systems_integration', 'system integration', 'System integration'),
    ('webhooks_and_events', 'event driven integration', 'Event-driven integration'),
    ('oauth_and_single_sign_on', 'oauth 2.0', 'OAuth 2.0'),
    ('oauth_and_single_sign_on', 'sso', 'SSO'),
    ('production_troubleshooting', 'debugging', 'Debugging'),
    ('solution_demonstrations', 'product demos', 'Product demos'),
    ('shell_scripting', 'bash', 'Bash'),
    ('terraform', 'hcl', 'HCL'),
    ('kubernetes', 'k8s', 'K8s'),
    ('continuous_integration', 'ci cd', 'CI/CD'),
    ('continuous_integration', 'github actions', 'GitHub Actions'),
    ('linux_administration', 'linux', 'Linux'),
    ('prometheus', 'promql', 'PromQL'),
    ('distributed_tracing', 'opentelemetry', 'OpenTelemetry'),
    ('incident_management', 'on call', 'On-call'),
    ('post_incident_review', 'blameless postmortem', 'Blameless postmortem'),
    ('microsoft_azure', 'azure', 'Azure'),
    ('user_interviews', 'customer interviews', 'Customer interviews'),
    ('product_roadmapping', 'roadmap planning', 'Roadmap planning'),
    ('prioritisation_frameworks', 'rice scoring', 'RICE scoring'),
    ('product_requirements', 'prd', 'PRD'),
    ('goal_setting_with_okrs', 'okrs', 'OKRs'),
    ('market_analysis', 'competitor analysis', 'Competitor analysis'),
    ('wcag_accessibility', 'accessibility', 'Accessibility'),
    ('interactive_prototyping', 'clickable prototypes', 'Clickable prototypes'),
    ('visual_hierarchy', 'layout', 'Layout'),
    ('design_critique', 'design review', 'Design review'),
    ('crm_pipeline_management', 'crm', 'CRM'),
    ('crm_pipeline_management', 'salesforce', 'Salesforce'),
    ('cold_outreach', 'outbound prospecting', 'Outbound prospecting'),
    ('lead_qualification', 'bant', 'BANT'),
    ('contract_negotiation', 'deal negotiation', 'Deal negotiation'),
    ('account_management', 'customer success', 'Customer success'),
    ('proposal_writing', 'bid writing', 'Bid writing'),
    ('markdown', 'md', 'MD'),
    ('docs_as_code', 'documentation as code', 'Documentation as code'),
    ('api_documentation', 'openapi', 'OpenAPI'),
    ('information_architecture', 'content structure', 'Content structure'),
    ('knowledge_base_management', 'help centre', 'Help centre'),
    ('support_ticket_analysis', 'ticket triage', 'Ticket triage'),
    ('tutorial_and_screencast_creation', 'screencasts', 'Screencasts')
  ) AS x(k, nm, a)
  WHERE EXISTS (SELECT 1 FROM "jobs"."catalogue_skill" s WHERE s.version = v AND s.key = x.k AND s.position >= 0
    AND NOT EXISTS (SELECT 1 FROM "jobs"."catalogue_skill" p WHERE p.version = latest AND p.key = x.k))
  ON CONFLICT DO NOTHING;
  INSERT INTO "jobs"."catalogue_skill_link" ("version", "skill_key", "pack_key", "competency_key", "competency", "importance", "role")
  SELECT v, x.k, '', x.ck, c.name, x.i, x.r FROM (VALUES
    ('typescript', 'code quality and testing', 'Code quality and testing', 5, 'fundamental'),
    ('typescript', 'system design in production', 'System design in production', 3, 'supporting'),
    ('sql', 'system design in production', 'System design in production', 4, 'fundamental'),
    ('sql', 'data quality and pipelines', 'Data quality and pipelines', 4, 'supporting'),
    ('postgresql', 'system design in production', 'System design in production', 4, 'fundamental'),
    ('postgresql', 'reliability and operations', 'Reliability and operations', 3, 'supporting'),
    ('rest_api_design', 'system design in production', 'System design in production', 5, 'fundamental'),
    ('rest_api_design', 'integration engineering', 'Integration engineering', 4, 'supporting'),
    ('git', 'delivery with a team', 'Delivery with a team', 4, 'fundamental'),
    ('git', 'code quality and testing', 'Code quality and testing', 3, 'supporting'),
    ('docker', 'reliability and operations', 'Reliability and operations', 3, 'supporting'),
    ('docker', 'shipping in the customer environment', 'Shipping in the customer environment', 3, 'supporting'),
    ('unit_testing', 'code quality and testing', 'Code quality and testing', 5, 'fundamental'),
    ('unit_testing', 'test automation design', 'Test automation design', 3, 'supporting'),
    ('code_review', 'code quality and testing', 'Code quality and testing', 4, 'fundamental'),
    ('code_review', 'delivery with a team', 'Delivery with a team', 3, 'supporting'),
    ('microservices_architecture', 'system design in production', 'System design in production', 5, 'fundamental'),
    ('microservices_architecture', 'reliability and operations', 'Reliability and operations', 3, 'supporting'),
    ('playwright', 'test automation design', 'Test automation design', 5, 'fundamental'),
    ('playwright', 'ci and release quality', 'CI and release quality', 3, 'supporting'),
    ('selenium', 'test automation design', 'Test automation design', 4, 'fundamental'),
    ('api_testing', 'test automation design', 'Test automation design', 4, 'fundamental'),
    ('api_testing', 'defect finding and reporting', 'Defect finding and reporting', 3, 'supporting'),
    ('test_case_design', 'test strategy and risk', 'Test strategy and risk', 4, 'fundamental'),
    ('test_case_design', 'defect finding and reporting', 'Defect finding and reporting', 4, 'supporting'),
    ('exploratory_testing', 'defect finding and reporting', 'Defect finding and reporting', 5, 'fundamental'),
    ('exploratory_testing', 'test strategy and risk', 'Test strategy and risk', 3, 'supporting'),
    ('performance_testing', 'test strategy and risk', 'Test strategy and risk', 4, 'fundamental'),
    ('performance_testing', 'ci and release quality', 'CI and release quality', 3, 'supporting'),
    ('defect_tracking', 'defect finding and reporting', 'Defect finding and reporting', 5, 'fundamental'),
    ('test_data_management', 'test automation design', 'Test automation design', 3, 'supporting'),
    ('test_data_management', 'ci and release quality', 'CI and release quality', 3, 'supporting'),
    ('risk_based_testing', 'test strategy and risk', 'Test strategy and risk', 5, 'fundamental'),
    ('python', 'modelling and evaluation', 'Modelling and evaluation', 4, 'fundamental'),
    ('python', 'data quality and pipelines', 'Data quality and pipelines', 4, 'fundamental'),
    ('python', 'code quality and testing', 'Code quality and testing', 3, 'supporting'),
    ('pandas', 'data quality and pipelines', 'Data quality and pipelines', 4, 'fundamental'),
    ('pandas', 'problem framing', 'Problem framing', 3, 'supporting'),
    ('scikit_learn', 'modelling and evaluation', 'Modelling and evaluation', 5, 'fundamental'),
    ('model_evaluation', 'modelling and evaluation', 'Modelling and evaluation', 5, 'fundamental'),
    ('model_evaluation', 'experimentation', 'Experimentation', 3, 'supporting'),
    ('feature_engineering', 'modelling and evaluation', 'Modelling and evaluation', 4, 'fundamental'),
    ('feature_engineering', 'data quality and pipelines', 'Data quality and pipelines', 3, 'supporting'),
    ('data_pipelines', 'data quality and pipelines', 'Data quality and pipelines', 5, 'fundamental'),
    ('data_pipelines', 'automation and tooling', 'Automation and tooling', 3, 'supporting'),
    ('a_b_testing', 'experimentation', 'Experimentation', 5, 'fundamental'),
    ('a_b_testing', 'outcomes with metrics', 'Outcomes with metrics', 3, 'supporting'),
    ('statistical_analysis', 'problem framing', 'Problem framing', 3, 'supporting'),
    ('statistical_analysis', 'experimentation', 'Experimentation', 4, 'fundamental'),
    ('data_cleaning', 'data quality and pipelines', 'Data quality and pipelines', 5, 'fundamental'),
    ('pytorch', 'modelling and evaluation', 'Modelling and evaluation', 4, 'fundamental'),
    ('stakeholder_workshops', 'customer problem discovery', 'Customer problem discovery', 5, 'fundamental'),
    ('systems_integration', 'integration engineering', 'Integration engineering', 5, 'fundamental'),
    ('systems_integration', 'shipping in the customer environment', 'Shipping in the customer environment', 3, 'supporting'),
    ('webhooks_and_events', 'integration engineering', 'Integration engineering', 4, 'fundamental'),
    ('data_migration', 'shipping in the customer environment', 'Shipping in the customer environment', 4, 'fundamental'),
    ('data_migration', 'integration engineering', 'Integration engineering', 3, 'supporting'),
    ('oauth_and_single_sign_on', 'integration engineering', 'Integration engineering', 4, 'fundamental'),
    ('oauth_and_single_sign_on', 'shipping in the customer environment', 'Shipping in the customer environment', 3, 'supporting'),
    ('production_troubleshooting', 'shipping in the customer environment', 'Shipping in the customer environment', 4, 'fundamental'),
    ('production_troubleshooting', 'reliability and operations', 'Reliability and operations', 3, 'supporting'),
    ('solution_demonstrations', 'customer problem discovery', 'Customer problem discovery', 3, 'supporting'),
    ('solution_demonstrations', 'working with ai systems', 'Working with AI systems', 2, 'supporting'),
    ('shell_scripting', 'shipping in the customer environment', 'Shipping in the customer environment', 3, 'supporting'),
    ('shell_scripting', 'automation and tooling', 'Automation and tooling', 4, 'fundamental'),
    ('terraform', 'infrastructure as code', 'Infrastructure as code', 5, 'fundamental'),
    ('terraform', 'automation and tooling', 'Automation and tooling', 3, 'supporting'),
    ('kubernetes', 'infrastructure as code', 'Infrastructure as code', 4, 'fundamental'),
    ('kubernetes', 'reliability and operations', 'Reliability and operations', 4, 'supporting'),
    ('continuous_integration', 'automation and tooling', 'Automation and tooling', 5, 'fundamental'),
    ('continuous_integration', 'ci and release quality', 'CI and release quality', 4, 'fundamental'),
    ('linux_administration', 'reliability and operations', 'Reliability and operations', 4, 'supporting'),
    ('linux_administration', 'infrastructure as code', 'Infrastructure as code', 3, 'supporting'),
    ('prometheus', 'observability', 'Observability', 5, 'fundamental'),
    ('distributed_tracing', 'observability', 'Observability', 5, 'fundamental'),
    ('distributed_tracing', 'incident response', 'Incident response', 3, 'supporting'),
    ('incident_management', 'incident response', 'Incident response', 5, 'fundamental'),
    ('post_incident_review', 'incident response', 'Incident response', 4, 'fundamental'),
    ('post_incident_review', 'reliability and operations', 'Reliability and operations', 3, 'supporting'),
    ('microsoft_azure', 'infrastructure as code', 'Infrastructure as code', 4, 'supporting'),
    ('microsoft_azure', 'observability', 'Observability', 3, 'supporting'),
    ('ansible', 'automation and tooling', 'Automation and tooling', 4, 'fundamental'),
    ('ansible', 'infrastructure as code', 'Infrastructure as code', 3, 'supporting'),
    ('user_interviews', 'discovery to decision', 'Discovery to decision', 5, 'fundamental'),
    ('user_interviews', 'research to decisions', 'Research to decisions', 3, 'supporting'),
    ('product_roadmapping', 'prioritisation', 'Prioritisation', 5, 'fundamental'),
    ('prioritisation_frameworks', 'prioritisation', 'Prioritisation', 5, 'fundamental'),
    ('prioritisation_frameworks', 'discovery to decision', 'Discovery to decision', 3, 'supporting'),
    ('product_analytics', 'outcomes with metrics', 'Outcomes with metrics', 5, 'fundamental'),
    ('product_analytics', 'discovery to decision', 'Discovery to decision', 3, 'supporting'),
    ('product_requirements', 'working with engineering and design', 'Working with engineering and design', 5, 'fundamental'),
    ('stakeholder_management', 'working with engineering and design', 'Working with engineering and design', 3, 'supporting'),
    ('stakeholder_management', 'prioritisation', 'Prioritisation', 4, 'supporting'),
    ('goal_setting_with_okrs', 'outcomes with metrics', 'Outcomes with metrics', 5, 'fundamental'),
    ('market_analysis', 'discovery to decision', 'Discovery to decision', 4, 'supporting'),
    ('market_analysis', 'prioritisation', 'Prioritisation', 3, 'supporting'),
    ('figma', 'interaction design craft', 'Interaction design craft', 4, 'fundamental'),
    ('figma', 'design systems', 'Design systems', 4, 'supporting'),
    ('figma', 'prototyping', 'Prototyping', 3, 'supporting'),
    ('wireframing', 'interaction design craft', 'Interaction design craft', 5, 'fundamental'),
    ('wireframing', 'prototyping', 'Prototyping', 3, 'supporting'),
    ('usability_testing', 'research to decisions', 'Research to decisions', 5, 'fundamental'),
    ('usability_testing', 'prototyping', 'Prototyping', 3, 'supporting'),
    ('design_tokens', 'design systems', 'Design systems', 5, 'fundamental'),
    ('component_libraries', 'design systems', 'Design systems', 5, 'fundamental'),
    ('component_libraries', 'interaction design craft', 'Interaction design craft', 3, 'supporting'),
    ('wcag_accessibility', 'interaction design craft', 'Interaction design craft', 5, 'fundamental'),
    ('wcag_accessibility', 'design systems', 'Design systems', 3, 'supporting'),
    ('interactive_prototyping', 'prototyping', 'Prototyping', 5, 'fundamental'),
    ('interactive_prototyping', 'research to decisions', 'Research to decisions', 3, 'supporting'),
    ('visual_hierarchy', 'interaction design craft', 'Interaction design craft', 4, 'fundamental'),
    ('visual_hierarchy', 'design systems', 'Design systems', 3, 'supporting'),
    ('design_critique', 'research to decisions', 'Research to decisions', 3, 'supporting'),
    ('design_critique', 'interaction design craft', 'Interaction design craft', 3, 'supporting'),
    ('crm_pipeline_management', 'prospecting and pipeline', 'Prospecting and pipeline', 5, 'fundamental'),
    ('crm_pipeline_management', 'closing sales', 'Closing sales', 3, 'supporting'),
    ('cold_outreach', 'prospecting and pipeline', 'Prospecting and pipeline', 5, 'fundamental'),
    ('discovery_calls', 'closing sales', 'Closing sales', 4, 'fundamental'),
    ('discovery_calls', 'client relationships', 'Client relationships', 3, 'supporting'),
    ('lead_qualification', 'prospecting and pipeline', 'Prospecting and pipeline', 4, 'fundamental'),
    ('contract_negotiation', 'negotiation', 'Negotiation', 5, 'fundamental'),
    ('contract_negotiation', 'closing sales', 'Closing sales', 3, 'supporting'),
    ('sales_forecasting', 'prospecting and pipeline', 'Prospecting and pipeline', 3, 'supporting'),
    ('sales_forecasting', 'closing sales', 'Closing sales', 3, 'supporting'),
    ('account_management', 'client relationships', 'Client relationships', 5, 'fundamental'),
    ('objection_handling', 'closing sales', 'Closing sales', 4, 'fundamental'),
    ('objection_handling', 'negotiation', 'Negotiation', 3, 'supporting'),
    ('proposal_writing', 'closing sales', 'Closing sales', 4, 'fundamental'),
    ('proposal_writing', 'client relationships', 'Client relationships', 3, 'supporting'),
    ('closing_techniques', 'closing sales', 'Closing sales', 5, 'fundamental'),
    ('closing_techniques', 'negotiation', 'Negotiation', 3, 'supporting'),
    ('technical_editing', 'clear task documentation', 'Clear task documentation', 5, 'fundamental'),
    ('technical_editing', 'understanding the product', 'Understanding the product', 3, 'supporting'),
    ('plain_language_writing', 'clear task documentation', 'Clear task documentation', 5, 'fundamental'),
    ('markdown', 'information structure', 'Information structure', 3, 'supporting'),
    ('markdown', 'clear task documentation', 'Clear task documentation', 3, 'supporting'),
    ('docs_as_code', 'clear task documentation', 'Clear task documentation', 4, 'fundamental'),
    ('docs_as_code', 'automation and tooling', 'Automation and tooling', 2, 'supporting'),
    ('api_documentation', 'understanding the product', 'Understanding the product', 5, 'fundamental'),
    ('api_documentation', 'clear task documentation', 'Clear task documentation', 4, 'supporting'),
    ('information_architecture', 'information structure', 'Information structure', 5, 'fundamental'),
    ('knowledge_base_management', 'working from tickets and feedback', 'Working from tickets and feedback', 4, 'fundamental'),
    ('knowledge_base_management', 'information structure', 'Information structure', 3, 'supporting'),
    ('support_ticket_analysis', 'working from tickets and feedback', 'Working from tickets and feedback', 5, 'fundamental'),
    ('support_ticket_analysis', 'understanding the product', 'Understanding the product', 3, 'supporting'),
    ('tutorial_and_screencast_creation', 'clear task documentation', 'Clear task documentation', 4, 'fundamental'),
    ('tutorial_and_screencast_creation', 'understanding the product', 'Understanding the product', 3, 'supporting'),
    ('style_guides', 'clear task documentation', 'Clear task documentation', 3, 'supporting'),
    ('style_guides', 'information structure', 'Information structure', 3, 'supporting')
  ) AS x(k, ck, n, i, r)
  JOIN "jobs"."catalogue_competency" c ON c.version = v AND lower(regexp_replace(btrim(c.name), '\s+', ' ', 'g')) = x.ck
  WHERE EXISTS (SELECT 1 FROM "jobs"."catalogue_skill" s WHERE s.version = v AND s.key = x.k)
    AND NOT EXISTS (SELECT 1 FROM "jobs"."catalogue_skill" p WHERE p.version = latest AND p.key = x.k)
  ON CONFLICT DO NOTHING;

  UPDATE "jobs"."catalogue_version"
  SET status = 'published', published_by = 'system:seed', published_at = now(),
    reason = 'Platform competencies with five levels, job type defaults and skills for every job type (AIV-P1-683)'
  WHERE version = v;
END $$;
