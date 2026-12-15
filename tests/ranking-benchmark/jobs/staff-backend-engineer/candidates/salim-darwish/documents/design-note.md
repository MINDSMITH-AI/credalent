# Premium collection retries
Author: Salim Darwish
Failed card collections were retried every hour, which got cards blocked. New schedule: retry on payday patterns, at most 4 attempts, stop on hard decline codes. Each attempt has an idempotency key of policy, period and attempt number, so a timeout followed by a retry cannot charge twice. Recovered premiums rose from 31% to 44% of failures over one quarter.
