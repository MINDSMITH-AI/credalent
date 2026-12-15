# Round 1 interview

Interviewer: Tell me about a bug you found.
Pavel: Server creation failing under load. Fifty at once, pool exhausted.
Interviewer: Functional regression experience?
Pavel: A smoke test, login and billing. Most of my work is load.
Interviewer: Pipelines?
Pavel: The load job runs weekly and fails on the threshold. It does not block releases.
Interviewer: Test plans?
Pavel: For load, yes: which endpoints, what numbers. Not for features.
