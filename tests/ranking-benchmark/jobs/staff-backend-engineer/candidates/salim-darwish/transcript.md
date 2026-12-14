# Round 1 interview

Interviewer: Tell me about a design of yours that is in production.
Salim: Collection retries. We were hammering cards hourly. We moved to four attempts around paydays and stop on hard declines.
Interviewer: Why a key per attempt and not per period?
Salim: The provider caches the response by key. With one key per period, the second real attempt would just return the first decline.
Interviewer: An incident?
Salim: A deploy sent reminders twice. We rolled back in ten minutes, and added a sent marker. I did not write it up until the next week.
Interviewer: How do you review others' designs?
Salim: We do a one-page note before anything over a week. I ask what happens if it runs twice.
