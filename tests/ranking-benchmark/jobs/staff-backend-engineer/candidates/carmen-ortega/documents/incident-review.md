# Incident review: duplicate settlement batch, June 2023
Commander and author: Carmen Ortega. Blameless.
A scheduler failover started two settlement runs. 212 merchants were queued twice; the bank cut-off had not passed, so no money moved twice. We cancelled the second file by hand.
Why: the run lock lived in memory. Fix: a unique index on (settlement date, merchant), so the database refuses the second batch. Also: alert when a run starts while another is open.
What went badly: it took 25 minutes to find who could cancel a bank file. That is now in the runbook.
