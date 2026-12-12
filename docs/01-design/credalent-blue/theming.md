# Theming and white label

Credalent has two layers. The core layer is fixed and is what makes the product recognisable. The theme layer is the small set of things a client workspace may change.

## What a workspace theme may set

| Token           | Default          | Rule for a client value                             |
| --------------- | ---------------- | --------------------------------------------------- |
| `action`        | `{brand}`        | 3:1 against `bg` and `surface`                      |
| `action-hover`  | `{brand-hover}`  | Darker than `action` in light, lighter in dark      |
| `on-action`     | white            | 4.5:1 on `action` and `action-hover`                |
| `action-subtle` | `{brand-subtle}` | A tint of `action`; `action-text` holds 4.5:1 on it |
| `action-text`   | `{brand-text}`   | 4.5:1 on `bg`, `surface` and `action-subtle`        |

Plus the workspace's logo and name. The four presets `accent-teal`, `accent-ink`, `accent-mulberry` and `accent-amber` (with `on-accent`) are ready-made values for `action`; "Mulberry" is the maroon client test case.

## What never changes

`brand`, `score-fill`, `hl`, the claim hatch, every status colour, `ai-*`, the type scale, radii, spacing and the Credalent logo. Scores, evidence, provenance and status look the same for every client.

## Where each brand shows

| Surface                                                                 | Brand                                                                              |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Website, sign-in, platform operations                                   | Credalent                                                                          |
| Candidate account and evidence portfolio                                | Credalent                                                                          |
| Recruiter workspace                                                     | Credalent, with the workspace's logo tile and name in the top bar                  |
| Application page, evidence request, candidate emails for a client's job | Workspace theme, "Powered by Credalent" in `meta`                                  |
| Client shortlist and decision pack                                      | Workspace theme on the header and primary button, "Powered by Credalent" in `meta` |

Apply a theme by overriding the five tokens on the page root. Never by editing component styles, and never with a raw hex value inside a screen.
