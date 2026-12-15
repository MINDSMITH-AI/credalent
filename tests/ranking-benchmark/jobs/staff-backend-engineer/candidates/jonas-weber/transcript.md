# Round 1 interview

Interviewer: Tell me about a design of yours that runs in production.
Jonas: The storage layer of our scheduler. Customers run it; we do not host it. Single writer with fencing instead of consensus.
Interviewer: Why?
Jonas: Fewer states to reason about. The price is failover time, and we document it.
Interviewer: An incident you handled?
Jonas: A customer lost jobs after a disk filled. I reproduced it in the simulator in a day; we had ignored an error on rename. I have not been woken at night for it, they operate it.
Interviewer: Have you changed a live system slice by slice?
Jonas: The log format. Read both, write new, remove the old reader a release later.
Interviewer: And leading others?
Jonas: I review a lot. I have not run a team.
