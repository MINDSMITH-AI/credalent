-- Custom migration (drizzle-kit generate --custom), AIV-P1-557: publishes the next catalogue version, a copy of the
-- latest published one with level 2 and level 4 descriptions on every competency and regional hint of the shipped
-- catalogue (matched by pack and name) and the code anchors of the other three QA starters (migration 0029 gave the
-- first). Published versions never change (ADR-013 point 4), so the texts arrive as a new version, built as a draft and
-- then published; jobs pinned to an earlier version keep their old descriptions and a new job pins this one. Entries an
-- operator added since version 1 are copied as they are (levels 2 and 4 stay empty until an operator saves them).
-- The indicators stay empty: operators write them in the console. The owner reviews these texts in the PR (#1604).
-- The texts feed none of the AI calls the catalogue eval covers (detectDomain, draftCompetencies), so no eval gates it.
-- An open draft would publish later under a lower number, hidden behind this version, so the migration stops instead:
-- publish or discard the draft first, then deploy again. Like 0017 and 0029, it writes no platform audit row; the
-- version row records system:seed and the reason.
DO $$
DECLARE
  latest integer;
  anchored integer;
  missing integer;
  note text;
  tbl text;
  cols text;
BEGIN
  IF EXISTS (SELECT 1 FROM "jobs"."catalogue_version" WHERE status = 'draft') THEN
    RAISE EXCEPTION 'AIV-P1-557: publish or discard the open catalogue draft before this migration runs.';
  END IF;
  SELECT max(version) INTO latest FROM "jobs"."catalogue_version";
  INSERT INTO "jobs"."catalogue_version" ("version", "status", "created_by", "created_at")
  VALUES (latest + 1, 'draft', 'system:seed', now());
  -- Parents before children (foreign keys: a job type's family first); every column but version, as a draft copies them.
  FOREACH tbl IN ARRAY ARRAY['catalogue_family', 'catalogue_job_type', 'catalogue_region', 'catalogue_pack', 'catalogue_pack_competency',
      'catalogue_regional_hint'] LOOP
    SELECT string_agg(quote_ident(column_name), ', ') INTO cols FROM information_schema.columns
      WHERE table_schema = 'jobs' AND table_name = tbl AND column_name <> 'version';
    EXECUTE format('INSERT INTO jobs.%I (version, %s) SELECT $1, %s FROM jobs.%I WHERE version = $2', tbl, cols, cols, tbl)
      USING latest + 1, latest;
  END LOOP;
  UPDATE "jobs"."catalogue_pack_competency" c SET "level_2" = v.l2, "level_4" = v.l4
  FROM (VALUES
    ('payments_fintech', 'Idempotent payment APIs and retries', 'Has fixed a duplicate-charge or retry bug in a payment API with guidance', 'Led the retry and idempotency design of a payment service, with failure tests and incident data showing no duplicate charges'),
    ('payments_fintech', 'Ledger and double-entry accounting', 'Has written postings for one payment type that balance, following an existing ledger design', 'Owned a production ledger for several payment types, with invariants tested and balances rebuilt from entries during a check'),
    ('payments_fintech', 'Reconciliation and settlement', 'Has matched a settlement file to transactions by hand or script and listed the breaks', 'Owned reconciliation for a settlement flow in production, with break rates measured and a routine for clearing them'),
    ('payments_fintech', 'PCI DSS scope reduction and tokenisation', 'Has used tokens or hosted fields in a checkout built by someone else and can say what stays out of scope', 'Led a change that removed a system from card data scope, with the review that confirmed it'),
    ('payments_fintech', '3-D Secure and SCA flows', 'Has handled the challenge and frictionless results of a 3-D Secure checkout on their own', 'Led authentication handling for a market, including exemptions and retries, with approval rates measured before and after'),
    ('payments_fintech', 'Fraud and risk signals', 'Has added or adjusted a velocity or blocklist rule and checked its effect on a sample', 'Owned a rule set in production, reviewing catch rate and false declines each month and changing rules as a result'),
    ('payments_fintech', 'Payment gateway and acquirer integration with webhooks', 'Has built a webhook handler that verifies signatures, following an existing pattern', 'Led a gateway integration used in production, with replay, out-of-order and missing-webhook cases tested and monitored'),
    ('payments_fintech', 'ISO 8583 and ISO 20022 messaging', 'Has mapped a handful of fields between a message format and an internal model, with a reviewer', 'Built and ran a message translation service in production, with response codes and reversals tested end to end'),
    ('payments_fintech', 'Authorisation and conversion rates', 'Has investigated a drop in approvals and named the likely cause with data', 'Owned approval-rate work for a market, with changes shipped, their measured effect and the decisions recorded'),
    ('payments_fintech', 'Scheme and regulatory rules', 'Has summarised a scheme or regulatory rule for a feature and checked the feature against it', 'Owned the rule requirements of a product through several releases, with the review trail kept current'),
    ('payments_fintech', 'Payment methods by market', 'Has set up a payment method in a test environment and described its costs and customer use', 'Launched several payment methods in a market, with adoption, cost and approval data reported to the team'),
    ('payments_fintech', 'Disputes and chargebacks', 'Has prepared evidence for a dispute and met its deadline with guidance', 'Ran the dispute process for a product, with deadlines tracked and win rate and chargeback ratio measured over time'),
    ('payments_fintech', 'Payment certification and test cards', 'Has run a set of test cards through a sandbox and recorded the expected result for each case', 'Led certification of an integration with an acquirer, with an automated case suite and issues closed before submission'),
    ('banking_islamic_finance', 'Core banking integration', 'Has called a core banking interface to read and post a simple transaction in a test system', 'Led an integration to a core banking system in production, with cut-off, retry and reconciliation handled and monitored'),
    ('banking_islamic_finance', 'AML/CFT transaction monitoring', 'Has run a monitoring scenario on sample data and described the alerts it produced', 'Owned the tuning of several monitoring scenarios, with alert volume and true-positive rate tracked over time'),
    ('banking_islamic_finance', 'KYC, eKYC and sanctions screening', 'Has built a screening check that handles one name variant and a simple review step', 'Led an onboarding or screening flow in production, with false matches measured and the review queue managed'),
    ('banking_islamic_finance', 'Islamic finance products (murabaha, ijara) in systems', 'Has calculated a profit schedule for one Islamic finance product and checked it against an approved example', 'Led the build of a product''s schedules, early settlement and rentals, with the Sharia review''s findings closed'),
    ('banking_islamic_finance', 'Open banking APIs', 'Has called an open banking API with a customer''s consent in a sandbox and read its responses', 'Led the open banking API or client of a product to launch, with consent, token and conformance tests passing and monitored'),
    ('banking_islamic_finance', 'Basel and IFRS 9 risk reporting', 'Has calculated an expected credit loss or capital figure for a small portfolio and checked it against a source', 'Owned a regulatory reporting calculation through a reporting cycle, with controls and reconciliation to the ledger'),
    ('banking_islamic_finance', 'Interest, profit and fee calculation testing', 'Has written tests for one calculation over a month end and a holiday and found whether it matches the rule', 'Led the calculation test suite for a product, with an independent check and defects found and closed'),
    ('banking_islamic_finance', 'Operational resilience and change control', 'Has prepared a change record with approval, rollback plan and test evidence for a bank system', 'Led a controlled release or recovery test for a critical service, with the evidence an auditor accepted'),
    ('healthcare', 'HL7 v2 messaging and FHIR R4 APIs', 'Has mapped a few fields of an HL7 v2 message to a FHIR resource and checked them with a validator', 'Led an integration layer for several message types, with error queues and reprocessing run in production'),
    ('healthcare', 'Clinical data privacy and consent', 'Has removed protected health information from logs and test data in a system, with guidance', 'Led privacy controls for a health product, including consent withdrawal and access review, with the audit evidence'),
    ('healthcare', 'Clinical coding (ICD-10, CPT) and claims', 'Has checked a claim against a payer''s rules and corrected the codes before submission', 'Led claims validation for several payers, with rejection rates measured and reduced over time'),
    ('healthcare', 'Interoperability with EMR systems', 'Has loaded a file or message from an EMR into a test system and matched a patient to a record', 'Led the integration of a product with an EMR in production, with patient matching and failed messages handled'),
    ('healthcare', 'Clinical safety and audit trails', 'Has added who, when and why to changes of a clinical record in a system, following an existing pattern', 'Led the clinical safety case of a product release, with hazards, controls and incidents reviewed'),
    ('ecommerce_marketplaces', 'Catalogue and search relevance', 'Has adjusted a filter or ranking rule in a catalogue search and checked its results on sample queries', 'Led relevance work for a catalogue in several languages, with an evaluation set the team trusts and measured results'),
    ('ecommerce_marketplaces', 'Checkout and cart at peak load', 'Has load-tested one checkout step and reported where it slowed down', 'Led checkout readiness for a sale event, with a capacity plan, targets and results reported afterwards'),
    ('ecommerce_marketplaces', 'Marketplace seller payouts', 'Has calculated one seller''s payout from orders, commission and refunds and checked it against payments', 'Led payout calculation for a marketplace in production, with holds, refunds and reconciliation handled'),
    ('ecommerce_marketplaces', 'Cash on delivery reconciliation', 'Has matched a courier''s remittance report to cash-on-delivery orders and listed the breaks', 'Led cash-on-delivery reconciliation across couriers, with delays and losses measured and reduced'),
    ('ecommerce_marketplaces', 'Order management and returns', 'Has built one order or return step with tests for its transitions, following an existing design', 'Led order and return handling across sellers or warehouses, with refund times and return rates measured'),
    ('ecommerce_marketplaces', 'Checkout conversion and experimentation', 'Has analysed a checkout funnel and proposed a change with the data behind it', 'Led an experimentation programme for a checkout, with results documented and shipped changes measured'),
    ('ecommerce_marketplaces', 'Recommendations and personalisation', 'Has built a simple recommender on sample data and compared it against a baseline', 'Led recommendations on a surface in production, with evaluation and guardrails and a measured effect'),
    ('logistics_mobility', 'Route and dispatch optimisation', 'Has changed a routing rule or time window in an existing solver and checked the route it produced', 'Led routing improvements for a delivery operation, with distance, cost and on-time rate measured before and after'),
    ('logistics_mobility', 'Warehouse management systems', 'Has built a receiving or put-away step in a warehouse flow and tested it on sample stock', 'Led a warehouse system for a site, with stock accuracy and throughput targets tracked'),
    ('logistics_mobility', 'Real-time tracking and ETAs', 'Has turned a stream of location events into a shipment status for a test route', 'Led tracking and arrival-time work for a delivery service, with the error measured against actual arrivals'),
    ('logistics_mobility', 'Carrier and customs integration', 'Has prepared a customs declaration from sample data and checked its codes', 'Led a carrier or customs integration in production, with rejections and holds handled and measured'),
    ('logistics_mobility', 'Last-mile delivery and proof of delivery', 'Has analysed failed first attempts for a delivery area and proposed a change', 'Led a delivery flow change for a city, with first-attempt success measured before and after'),
    ('logistics_mobility', 'Volume forecasting and capacity planning', 'Has built a volume forecast for one lane or site and measured its error', 'Led forecasting and capacity planning for a region through peaks, with the error and cost tracked'),
    ('government_public_sector', 'National digital identity sign-in', 'Has added sign-in with a government identity provider in a test environment, following an example', 'Led identity sign-in for a service to launch, with assurance levels, fallback and security review done'),
    ('government_public_sector', 'Arabic-first and accessible services', 'Has switched a page to right to left and fixed the layout and one WCAG failure it exposed', 'Led a bilingual accessible service through an audit, with fixes tracked and user testing done'),
    ('government_public_sector', 'Data classification and security frameworks', 'Has listed the data classes of a service and the controls each needs', 'Led a service through a security framework assessment, with findings closed and evidence kept current'),
    ('government_public_sector', 'Service integration across agencies', 'Has called another agency''s API with consent in a test environment and read the response', 'Led an agency-to-agency integration to launch, with consent, audit and failure handling monitored'),
    ('government_public_sector', 'Public tender and service-level delivery', 'Has traced a tender''s requirements to the tests that would show them met', 'Led a public sector delivery from requirements to acceptance, with traceability and acceptance records kept'),
    ('government_public_sector', 'Life-event service design', 'Has mapped a life event across the services and agencies it touches and listed the pain points', 'Led a service redesign for a life event, with completion rate and time taken measured before and after'),
    ('telecom', 'OSS/BSS systems', 'Has traced one order through OSS and BSS and listed where it can fail', 'Led an order-to-activation flow in production, with fallout rates and activation times measured'),
    ('telecom', 'TM Forum Open APIs', 'Has called one TM Forum Open API against a reference implementation and read the responses', 'Led an API layer built on the standards for a product, with conformance tests and change records kept'),
    ('telecom', '5G core and network functions', 'Has deployed a network function in a lab and read its traces', 'Led a network function deployment, with performance, failover and upgrade tests recorded'),
    ('telecom', 'Number portability and provisioning', 'Has run a port request in a test system and read why it was accepted or rejected', 'Led porting or eSIM provisioning for a product, with rejection and rollback handling measured'),
    ('telecom', 'Billing mediation and charging', 'Has rated a set of usage records with an existing rule and checked the charges', 'Led mediation and rating for a product, with revenue assurance findings closed'),
    ('telecom', 'Network automation', 'Has written a script that changes a device setting through NETCONF in a lab', 'Led an automation of a network change in production, with failures measured and reduced'),
    ('telecom', 'Network quality and churn analytics', 'Has built a report of quality counters for a cell group and compared it with churn', 'Led a churn or quality model into use, with accuracy and the action it drove measured'),
    ('energy_utilities', 'OT and SCADA security (IEC 62443)', 'Has drawn the zones and conduits of a small control system and listed the remote access paths', 'Led an OT security assessment for a site, with its findings closed and monitoring in place'),
    ('energy_utilities', 'Asset integrity and maintenance data', 'Has built a maintenance record view from inspection data and checked it against the asset list', 'Led asset integrity data for a plant, with reliability gains measured and audit findings closed'),
    ('energy_utilities', 'Smart metering and grid data', 'Has loaded interval readings into a test pipeline and applied one validation rule', 'Led a meter data pipeline in production, with completeness and latency measured'),
    ('energy_utilities', 'HSE incident reporting systems', 'Has built an incident report form with notifications, following an existing design', 'Led an HSE reporting system on several sites, with reporting rates and closure times measured'),
    ('energy_utilities', 'Industrial protocols and historians', 'Has polled a tag from a simulator and stored it with its quality flag', 'Led a field data integration for a site, with data quality and latency measured'),
    ('energy_utilities', 'Load and renewable generation forecasting', 'Has built a load or generation forecast for one site and compared it with actuals', 'Led forecasting for an operations team, with error targets tracked and met')
  ) AS v(pack_key, name, l2, l4)
  WHERE c.version = latest + 1 AND c.pack_key = v.pack_key AND c.name = v.name AND c.level_2 IS NULL;
  UPDATE "jobs"."catalogue_regional_hint" c SET "level_2" = v.l2, "level_4" = v.l4
  FROM (VALUES
    ('payments_fintech', 'CBUAE payment and stored-value rules', 'Has read the licence conditions and listed which ones a feature touches', 'Owned a product''s compliance work for these rules across releases, with records kept for review'),
    ('payments_fintech', 'Aani instant payments', 'Has made a test payment through an Aani sandbox and read its status messages', 'Led an Aani integration to launch, with status, timeout and failure handling tested and monitored'),
    ('payments_fintech', 'Local acquirer integration', 'Has sent test payments through an acquirer for the market and compared the results', 'Owned an acquirer integration in production, including its settlement files and exception handling'),
    ('payments_fintech', 'mada scheme integration', 'Has handled mada test cards in a sandbox and routed a co-badged card correctly with guidance', 'Led mada acceptance to launch, with routing, approval and settlement checked against the scheme''s certification'),
    ('payments_fintech', 'SADAD bill payments', 'Has built a bill presentment or notification handler for SADAD in a sandbox', 'Led a SADAD biller integration to launch, with duplicate and late notification handling proven in production'),
    ('payments_fintech', 'SAMA payment rules', 'Has checked a feature against SAMA payment rules and listed the gaps', 'Owned a product''s SAMA compliance work across releases, with records kept for review'),
    ('payments_fintech', 'UPI and NPCI rules', 'Has run a UPI collect or intent flow in a sandbox and read its status results', 'Led a UPI integration to launch, with pending, timeout and reversal handling monitored in production'),
    ('payments_fintech', 'RBI payment aggregator guidelines', 'Has checked a merchant onboarding flow against the guidelines and listed the gaps', 'Owned a product''s compliance work against the guidelines across releases, with records kept for review'),
    ('payments_fintech', 'Card-on-file tokenisation', 'Has used a token instead of a stored card number in a payment flow built by someone else', 'Led token handling for a card-on-file product, including updates and deletions, with repeat-payment data to show it'),
    ('banking_islamic_finance', 'CBUAE open finance framework', 'Has made a consent request and revoked it in a sandbox and read the framework''s responses', 'Led an open finance integration to launch, with consent, monitoring and incident handling in production'),
    ('banking_islamic_finance', 'UAE PASS eKYC', 'Has called UAE PASS in a sandbox and read the verified data returned', 'Led UAE PASS onboarding to launch, with completion rates and failure handling monitored'),
    ('banking_islamic_finance', 'CBUAE AML/CFT and suspicious transaction reporting', 'Has written the data a suspicious transaction report needs from a sample case', 'Owned monitoring or reporting changes to meet the rules, with the review trail and inspection findings closed'),
    ('banking_islamic_finance', 'SAMA open banking framework', 'Has called a sandbox API for the framework and read its responses with a consent in place', 'Led an integration under the framework to launch, with consent and monitoring handled in production'),
    ('banking_islamic_finance', 'Nafath identity verification', 'Has run a Nafath approval request in a sandbox and read the result', 'Led Nafath verification to launch, with completion rates and failure handling monitored'),
    ('banking_islamic_finance', 'SAMA Sharia governance framework', 'Has listed which of a system''s records a Sharia review would read', 'Owned the system controls a product''s Sharia reviews relied on, across several review cycles'),
    ('banking_islamic_finance', 'SAMA cyber security framework', 'Has mapped a system''s controls to one domain of the framework and listed the gaps', 'Led a bank system''s assessment findings to closure, with controls evidenced and kept current'),
    ('banking_islamic_finance', 'Account aggregator consent flows', 'Has made a consent request and a data fetch in a sandbox and read the responses', 'Led an account aggregator integration to launch, with consent expiry and audit records handled'),
    ('banking_islamic_finance', 'Aadhaar eKYC and video KYC', 'Has built a simple eKYC onboarding step in a sandbox that follows the allowed methods', 'Led eKYC or video KYC onboarding to launch, with completion and rejection data reviewed'),
    ('banking_islamic_finance', 'RBI digital lending guidelines', 'Has checked a lending flow against the guidelines and listed the gaps', 'Owned a lending product''s compliance work through several releases, with records kept for audit'),
    ('healthcare', 'DHA NABIDH health information exchange', 'Has read NABIDH''s interface requirements and run test messages through its sandbox', 'Led NABIDH onboarding for a facility to go-live, with test evidence and support records kept'),
    ('healthcare', 'DoH Malaffi health information exchange', 'Has read Malaffi''s interface requirements and run test messages through its sandbox', 'Led Malaffi onboarding for a facility to go-live, with test evidence and support records kept'),
    ('healthcare', 'NPHIES eligibility, prior authorisation and claims', 'Has built an NPHIES eligibility check against a sandbox with guidance', 'Led an NPHIES integration to launch, with rejections measured and reprocessing handled'),
    ('healthcare', 'ABDM health IDs and consent', 'Has linked an ABHA ID or requested consent in a sandbox and read the responses', 'Led an ABDM integration to launch, with consent and audit records handled in production'),
    ('ecommerce_marketplaces', 'UAE VAT on e-commerce', 'Has checked an online sale''s invoice and return against the VAT rules and listed the gaps', 'Owned VAT handling for an online store through a filing cycle, with records kept for review'),
    ('ecommerce_marketplaces', 'UAE e-invoicing (Peppol)', 'Has produced an e-invoice file for a sample sale and run it through a validator', 'Led an e-invoicing integration to launch, with rejections measured and handled'),
    ('ecommerce_marketplaces', 'UAE e-commerce and consumer protection rules', 'Has checked a store page or checkout against the rules and listed the gaps', 'Owned the store''s compliance work against the rules through several releases, with records kept'),
    ('ecommerce_marketplaces', 'ZATCA e-invoicing (Fatoora)', 'Has produced an e-invoice for a sample sale and submitted it to the platform''s sandbox', 'Led e-invoicing to launch, with clearance or reporting handled and rejections reprocessed'),
    ('ecommerce_marketplaces', 'GST invoicing and e-invoices', 'Has produced a GST invoice for a sample sale and checked its tax lines', 'Led GST handling for a marketplace through a filing cycle, with reconciliation kept'),
    ('ecommerce_marketplaces', 'ONDC network integration', 'Has made a test order through a buyer or seller app on the network''s sandbox', 'Led an ONDC integration to launch, with order and settlement handling monitored'),
    ('logistics_mobility', 'UAE customs and free-zone procedures', 'Has prepared a free-zone movement declaration from sample data and checked its status handling', 'Led customs and free-zone flows for a business in production, with clearance times measured'),
    ('logistics_mobility', 'FASAH customs platform', 'Has run a clearance document through a FASAH sandbox and read the rejection reasons', 'Led a FASAH integration to launch, with rejection handling and clearance times measured'),
    ('logistics_mobility', 'E-way bill integration', 'Has generated an e-way bill for a sample consignment and updated its vehicle details', 'Led e-way bill generation for a business in production, with failures and extensions handled'),
    ('government_public_sector', 'UAE PASS sign-in and digital signature', 'Has signed a document with UAE PASS in staging and read the result', 'Led UAE PASS sign-in and signing to launch, with completion and failure handling monitored'),
    ('government_public_sector', 'UAE information assurance standards', 'Has mapped a service''s controls to one group of the standards and listed the gaps', 'Led a service''s assessment findings to closure, with controls evidenced and kept current'),
    ('government_public_sector', 'Nafath sign-in and approval', 'Has run a Nafath approval request in staging and read the result', 'Led Nafath sign-in to launch, with completion and failure handling monitored'),
    ('government_public_sector', 'NCA essential cybersecurity controls (ECC)', 'Has mapped a system''s controls to one domain of the controls and listed the gaps', 'Led a system''s assessment findings to closure, with controls evidenced and kept current'),
    ('government_public_sector', 'DigiLocker issuer and requester APIs', 'Has issued or fetched a document in the DigiLocker sandbox with consent', 'Led a DigiLocker integration to launch, with volumes and failures monitored'),
    ('government_public_sector', 'Aadhaar authentication', 'Has made an Aadhaar authentication request in a sandbox with consent and masking applied', 'Led Aadhaar authentication to launch through an authorised agency, with failures monitored'),
    ('telecom', 'TDRA telecom rules', 'Has checked a feature against a TDRA rule and listed the gaps', 'Owned a product''s TDRA compliance work across releases, with records kept for review'),
    ('telecom', 'CST telecom rules', 'Has checked a feature against a CST rule and listed the gaps', 'Owned a product''s CST compliance work across releases, with records kept for review'),
    ('telecom', 'TRAI and DoT rules', 'Has registered a message template and tested its filtering in a sandbox', 'Owned a product''s TRAI and DoT compliance work across releases, with records kept for audit'),
    ('energy_utilities', 'Abu Dhabi DoE regulatory rules', 'Has checked a system feature against a DoE rule and listed the gaps', 'Owned a system''s DoE compliance work across releases, with records kept for review'),
    ('energy_utilities', 'WERA water and electricity rules', 'Has checked a system feature against a WERA rule and listed the gaps', 'Owned a system''s WERA compliance work across releases, with records kept for review'),
    ('energy_utilities', 'NCA operational technology controls (OTCC)', 'Has mapped a control system to one group of the OT controls and listed the gaps', 'Led a site''s assessment findings to closure, with controls evidenced and kept current'),
    ('energy_utilities', 'CEA metering and cybersecurity rules', 'Has checked a system feature against a CEA regulation and listed the gaps', 'Owned a system''s CEA compliance work across releases, with records kept for review')
  ) AS v(pack_key, name, l2, l4)
  WHERE c.version = latest + 1 AND c.pack_key = v.pack_key AND c.name = v.name AND c.level_2 IS NULL;
  -- Merged into the anchors the job type already has ("Test automation design"); on a name that is not a starter they
  -- would make every later publish refuse (validCodeAnchors), so they are skipped when the starters are not all there.
  UPDATE "jobs"."catalogue_job_type" SET "code_anchors" = "code_anchors" || jsonb_build_object(
    'Defect finding and reporting', '{
  "1": [
    "Bug reports say that something does not work, with no steps to repeat it",
    "no expected result beside the actual one",
    "no environment or version named"
  ],
  "3": [
    "Reports give the steps, the expected and actual result and the environment",
    "separates a defect from a request or a flaky test",
    "links the report to the failing test or log"
  ],
  "5": [
    "Finds defects by exploring edge and failure cases, not only by scripted checks",
    "reports reduce a defect to a minimal reproduction or a root cause",
    "tracks defects found against defects that reached production over time"
  ]
}'::jsonb,
    'CI and release quality', '{
  "1": [
    "Tests run only on a developer''s machine",
    "a failing pipeline step is rerun until it passes",
    "no check blocks a release"
  ],
  "3": [
    "Tests run on every pull request and a failing test blocks the merge",
    "flaky tests are tracked and fixed or set aside",
    "test results are kept for each run"
  ],
  "5": [
    "Quality gates cover tests, changed-code coverage and release checks",
    "pipeline time and flake rate are measured and improving",
    "a release is held or rolled back on test data"
  ]
}'::jsonb,
    'Test strategy and risk', '{
  "1": [
    "A test plan lists features with no reason for what is tested first",
    "one kind of test is used for everything",
    "nothing says what is not tested"
  ],
  "3": [
    "The plan ties tests to risks and says what is left untested and why",
    "unit, API and end-to-end tests each have a stated reason",
    "the plan changes after a defect reaches production"
  ],
  "5": [
    "The strategy covers several teams or products with a shared risk model",
    "coverage decisions use defect and incident data",
    "tests are removed when they stop earning their place"
  ]
}'::jsonb
  )
  WHERE version = latest + 1 AND key = 'qa_test_automation' AND state <> 'archived'
    AND ARRAY['Defect finding and reporting', 'CI and release quality', 'Test strategy and risk'] <@ starter_competencies;
  GET DIAGNOSTICS anchored = ROW_COUNT;
  IF anchored <> 1 THEN
    RAISE NOTICE 'AIV-P1-557: qa_test_automation lacks the three QA starters in catalogue version %, code anchors skipped.', latest;
  END IF;
  -- An operator may have renamed or archived a shipped entry on an environment: its levels stay empty, the deploy goes on.
  SELECT (SELECT count(*) FROM "jobs"."catalogue_pack_competency" WHERE version = latest + 1 AND (level_2 IS NULL OR level_4 IS NULL))
    + (SELECT count(*) FROM "jobs"."catalogue_regional_hint" WHERE version = latest + 1 AND (level_2 IS NULL OR level_4 IS NULL))
    INTO missing;
  RAISE NOTICE 'AIV-P1-557: % competencies and hints of version % still lack level 2 or level 4.', missing, latest + 1;
  note := CASE WHEN missing = 0 THEN 'for every competency' ELSE format('for the shipped competencies (%s entries still without levels 2 and 4)', missing) END;
  UPDATE "jobs"."catalogue_version"
  SET status = 'published', published_by = 'system:seed', published_at = now(),
    reason = 'Five proficiency levels ' || note || ' and code anchors for the QA starters (AIV-P1-557), texts reviewed by the owner on #1604'
  WHERE version = latest + 1;
END $$;
