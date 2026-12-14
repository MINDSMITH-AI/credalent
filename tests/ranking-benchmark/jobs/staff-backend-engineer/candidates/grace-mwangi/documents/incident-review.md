# Incident review: transfer timeouts, August 2022
Lead: Grace Mwangi.
A slow partner API held database connections open inside a transaction; the pool ran out and unrelated transfers failed for 41 minutes.
Actions taken: cut the partner off with a manual flag; drained; re-enabled.
Changes: no network call inside a transaction (lint rule and review checklist), per-partner concurrency limit and circuit breaker, alert on pool wait time, which would have fired 9 minutes earlier.
Open: partner status is still polled, not pushed.
