# Round 1 interview

Interviewer: Tell me about a design of yours that is in production.
Bilal: Invoice generation. We could not stop the nightly run, so the monolith writes an outbox row in the same transaction and the billing service consumes it.
Interviewer: Why not call the service directly?
Bilal: A crash between our commit and the call loses the invoice and nothing tells you. With the outbox the worst case is a duplicate, and we dedupe on the event id.
Interviewer: What did it cost you?
Bilal: Lag, up to a minute, and a table we forgot to prune for two months until the query got slow.
Interviewer: An incident you handled?
Bilal: A bank file was rejected and payouts retried into a second rejection. I stopped the job, fixed the field format, and replayed. Afterwards we validate the file before sending and alert on any rejection.
Interviewer: How would you split a ledger?
Bilal: I would not split the writes first. Move reads and reports out, then one posting type at a time with a comparison. I have not done it at your size.
