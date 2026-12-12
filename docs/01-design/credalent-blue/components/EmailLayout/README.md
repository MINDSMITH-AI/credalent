# EmailLayout

The transactional email frame: a 600px single column with the logo, one message, one button and a plain footer.

You provide: a headline that says what the email is for, two or three sentences, one primary button, and the footer line naming who it is sent on behalf of.

- Emails cannot use CSS variables. Compile every token to its literal light-theme value, lay out with tables, and inline styles. The font stack falls back to Arial.
- The mint highlight marks the one thing the recipient must do or provide. One highlight per email; none when nothing is required.
- Candidate emails for a client's job carry the workspace logo and accent on the header and button, with "Sent by Credalent on behalf of …" in the footer. Evidence styling stays Credalent's.
- Always say what happens if the person does nothing.
- Every email has a plain-text version; the highlighted span is wrapped in _asterisks_ there.
