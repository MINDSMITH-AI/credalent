# Round 1 interview

Interviewer: Tell me about a design of yours that is in production.
Devika: The settlement matcher. It was already there when I took it over, and I redesigned the matching rules.
Interviewer: Your CV says you designed and wrote it alone.
Devika: The rules, yes. The base service was written before me. I should have put that more clearly.
Interviewer: What trade-off did you make in the rules?
Devika: We match loosely on reference only above a confidence score; below it, a person looks. More manual work, but no wrong matches posted.
Interviewer: An incident?
Devika: The bank changed a date format and everything became a break. I added a parser fallback and an alert on the break count.
