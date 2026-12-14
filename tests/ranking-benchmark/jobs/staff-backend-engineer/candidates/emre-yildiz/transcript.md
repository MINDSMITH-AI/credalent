# Round 1 interview

Interviewer: Tell me about a design of yours that is in production.
Emre: The search cache. We cache results for two minutes, and the price is checked again at booking.
Interviewer: What did you trade off?
Emre: Sometimes a price on the list is old. We decided it is acceptable because booking checks again.
Interviewer: An incident you handled?
Emre: Redis restarted and the database got all the traffic. My senior handled it, I helped by adding request coalescing after.
Interviewer: Have you worked with a ledger or money movement?
Emre: No. I would like to learn it.
