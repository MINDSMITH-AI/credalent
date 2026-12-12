# Button

Buttons start an action; links go somewhere.

Classes: `cr-btn` (secondary), plus `cr-btn--primary`, `cr-btn--ghost`, `cr-btn--sm` (36px, fine pointers only), `cr-btn--lg` (52px, website and sign-in). `cr-link` for inline navigation. You provide the label and, optionally, one Lucide icon.

- One primary button per view. It is the only thing filled with `action`.
- Labels are a verb and an object in sentence case: "Review decision pack", "Add CVs". Never "Submit" or "OK".
- A trailing arrow means "this takes you to the next step". A leading plus means "create". No other decoration.
- Standard height is 44px, the touch minimum. Disabled buttons keep their label and say why nearby.
