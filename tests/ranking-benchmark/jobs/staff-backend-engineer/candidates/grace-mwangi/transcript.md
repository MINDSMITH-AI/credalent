# Round 1 interview

Interviewer: Tell me about an incident.
Grace: A partner slowed down and we held database connections while waiting for it. Everything failed, not just that partner.
Interviewer: What changed?
Grace: No calls inside transactions, a limit per partner, a breaker, and an alert on pool wait. The next time that partner slowed, only their transfers queued.
Interviewer: A design of yours?
Grace: The guard around partner calls, and the status reconciliation job. The transfer core was designed with our architect; I would say I shaped it, I did not author it.
Interviewer: What did the breaker cost?
Grace: We fail some transfers quickly that might have succeeded slowly. Product accepted that with a retry message.
Interviewer: How would you approach our ledger?
Grace: First the dashboards and budgets, so any slice we move can be judged. Then the slice with the clearest reconciliation.
