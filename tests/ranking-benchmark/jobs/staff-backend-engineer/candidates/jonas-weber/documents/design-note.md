# Scheduler storage: why a single writer
Author: Jonas Weber
We considered a consensus group per shard and a single writer with a fenced lease. We chose the lease: our customers accept 30 seconds of failover, and we can explain the failure modes of one writer to them. Fencing tokens are checked on every write so a paused old writer cannot commit. If a customer needs sub-second failover this decision is wrong and we would revisit it.
