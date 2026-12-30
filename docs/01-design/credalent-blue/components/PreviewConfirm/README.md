# PreviewConfirm

The dialog for any change the assistant proposes or any action that cannot be undone: show before and after, then ask.

You provide: a title phrased as a question, the current and proposed values, one sentence on what happens next and who is contacted, and the buttons.

- The proposed value is outlined in `brand`; the current value sits on `surface-subtle`.
- Assistant proposals carry the violet "Suggested by Credalent" chip. The person, not the assistant, confirms: a human records every hiring outcome.
- Buttons: right-aligned, Cancel, then Edit, then the one primary named after the action ("Confirm move"). Never "Yes" and "No".
- No footer sentence: the card does not say that nothing changes until you confirm (AIV-P1-463).
- Dialogs are 720px wide, `radius-dialog`, `shadow-pop`, over a 40% `panel` scrim. On mobile they become bottom sheets.
