# Posting path redesign (extract)
Author: Carmen Ortega, 2022

Problem: one balance row per account serialised all postings for large merchants; p99 posting time reached 1.8 s at peak.
Rejected: sharding by account (cross-shard transfers are the common case for us); eventual balances everywhere (card authorisation needs a strict available balance).
Chosen: append-only entries, strict balance only for accounts that need authorisation, bucketed balance rows for merchant accounts, a sweeper that folds buckets.
Migration: dual posting behind a flag, an hourly invariant job comparing old and new balances, cut over by account cohort over six weeks. p99 after: 140 ms.
Cost: reading a merchant balance now sums up to 32 rows, and the sweeper is one more thing to page on.
