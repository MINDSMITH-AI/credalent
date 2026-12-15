# Round 1 interview

Interviewer: Tell me about a design of yours that is in production.
Carmen: The posting path. Large merchants queued behind one balance row. We went to append-only entries with bucketed balances where authorisation does not need a strict number.
Interviewer: Why not shard?
Carmen: Most of our transfers cross accounts, so we would have traded a lock for a distributed transaction.
Interviewer: How did you know the new path was right?
Carmen: An hourly job compared balances. It caught a reversal that posted to the old path only. We fixed it and restarted that cohort's two weeks.
Interviewer: An incident?
Carmen: Two settlement runs after a failover. The lock was in memory, which I had approved in review. Now a unique index refuses the second batch.
Interviewer: How do you work with engineers who disagree with your review?
Carmen: I ask them to write the failure they think I am inventing. Sometimes they are right and I drop it.
