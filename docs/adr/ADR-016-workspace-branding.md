# ADR-016: Workspace branding, senders and sending domains

- **Status:** Proposed, 29 Nov 2026, until the owner accepts it on #519. Points 1, 2, 3 and 7 are built in AIV-P2-077, and their candidate-page part (the accent link, the live branding and the logo at `/r/<token>/logo`) in AIV-P2-079; each "Decision for the owner" in points 2, 4, 5 and 6 is open, and nothing in those is built, except point 2's email logo: AIV-P2-078 (8 Dec 2026) built option 3 so branded email works, pending the owner's acceptance (no infrastructure changed; nothing is emailed in the pilot while `OUTBOUND` is off).
- **Ticket:** AIV-P2-076 (#519). Built by AIV-P2-077 (#520, Settings and the decision pack); emails AIV-P2-078 (#521); candidate pages AIV-P2-079; domains AIV-P5-021; plans AIV-P5-013 (#230).
- **Amended 15 Dec 2026 (point 8, AIV-P1-551, owner's request):** an agency may also set its own brand colour, and the decision pack and its invitation email take a prominent branded header. Points 1 and 2 stay for the four named accents, which are still the fallback.
- **Amends:** [DESIGN.md](../../DESIGN.md) ("Ink does the work": the workspace accent exception) and [AGENTS.md](../../AGENTS.md) section 4 (no raw hex: the accent is a token, never a hex value).

## Context

The design canvas gives a workspace its own branding: a logo, an accent colour and its name in the header of every email it sends and on its candidate-facing pages, with "Powered by Credalent" in the footer (Settings artboard, Branding section; ELayout). Since 29 Nov 2026 the hiring owner also sees it on the decision pack and its "Preview as the hiring owner sees it" view (#520). Settings also draws a candidate page address (`gulftalent.credalent.example`), a custom domain ("careers.yourcompany.com") and "Send as your own address".

Two rules stand in the way:

- DESIGN.md "Ink does the work" and AGENTS.md section 4: colour comes from the Case file tokens only, never a raw hex value, and the highlighter marks cited evidence (and, in emails, what the recipient must do) and nothing else.
- AGENTS.md 1.10: data and services stay in UAE North; no cross-region processing without an ADR.

What exists today (29 Nov 2026):

- `infra/modules/communication.bicep`: one Email Communication Service and one Communication Services resource, both `location: 'global'` with `dataLocation: 'UAE'`, linked to the **Azure-managed** domain only (`DoNotReply@<guid>.azurecomm.net`, low send limits), engagement tracking off. A verified custom domain is a recorded `shortcut:` for the pilot.
- `infra/modules/storage.bicep`: one storage account, `allowBlobPublicAccess: false`, every container `publicAccess: 'None'`.
- `@credalent/files`: uploads go to `uploads-quarantine`, are scanned (dev: settled without a scan, [ADR-008](ADR-008-dev-environment-shares-medvya-dev.md)), then move to a private container. Nothing is publicly readable.

## Decision

### 1. The accent is one of four named tokens

`@credalent/tokens` defines four accents, light and dark, plus the text colour that sits on them:

| Stored name | Label     | Token               | Light     | Dark      |
| ----------- | --------- | ------------------- | --------- | --------- |
| `teal`      | Deep teal | `--accent-teal`     | `#0B3D5C` | `#8CC8EA` |
| `ink`       | Ink       | `--accent-ink`      | `#1B1720` | `#F4F1F6` |
| `mulberry`  | Mulberry  | `--accent-mulberry` | `#7A2A5E` | `#E7A6D3` |
| `amber`     | Amber     | `--accent-amber`    | `#8A4B08` | `#F2B56B` |
|             |           | `--on-accent`       | `#FFFFFF` | `#1B1720` |

The light values are the Settings artboard's swatches. The dark values are lighter shades of the same hue, so that ink text (`--on-accent`) sits on the tile and the accent reads as link text on the dark surfaces.

- **The workspace stores the name** (`teal`, `ink`, `mulberry`, `amber`), never a hex value. A workspace with none saved gets `ink`, the default ELayout draws.
- **Contrast is checked at build time, so no saved accent can fail.** A unit test in `packages/tokens` checks, in both themes, that `--on-accent` on each accent and each accent on `--surface`, `--surface-raised`, `--surface-subtle` and `--bg` reach 4.5:1 (WCAG 2.2 AA for text). The server accepts only a name from that tested list. That is what Settings relies on when it shows only the tested accents.
- **Where an accent may appear:** the workspace's logo tile (the initials ground, when there is no logo), and its links and primary button on candidate-facing pages (AIV-P2-079); the logo tile and button in its emails (AIV-P2-078); the logo tile and the branded header's 4 px accent strip on the decision pack and its hiring-owner preview (AIV-P2-077); the Branding section's own swatches and preview.
- **Where it never appears:** scores, score ranges, evidence, provenance and strength, the highlighter, status colour, value-basis markers, and the rest of the recruiter app (shell, navigation, buttons, focus ring). Cited evidence is marked with `--hl` only, on every branded page and email: the accent never stands in for it.

### 2. The logo goes through `@credalent/files`

- Purpose `workspace_logo`: PNG or SVG, at most 1 MB, uploaded by an admin from Settings, scanned like every upload. It must be **square and at least 256 px** (an SVG: square by its `width` and `height`, or its `viewBox`; a vector has no pixel minimum). The browser checks before uploading, so the refusal is immediate ("Use a square logo of at least 256 px.", "Use a PNG or SVG file."); the server checks the clean file's bytes again before saving the branding (AGENTS.md 3.7).
- **SVG is neutralised before anyone sees it.** It is only ever shown through `<img>` (a script in an image never runs) and served by the app with `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox` and `X-Content-Type-Options: nosniff`, so opening the file directly runs nothing either.
- **Where it is read:** the web app serves the active workspace's logo to its signed-in members from a route that reads the clean file in the workspace's scoped transaction (`/api/branding/logo`), never with a storage URL. A shared link's page (the client shortlist, AIV-P1-291) shows the logo through the link itself, `/share/<token>/logo`: the token is the only credential, as for the page; only a live link serves, only the logo file id stored with that link when it was shared, read under row-level security in the link's own workspace, checked to be a clean `workspace_logo` file, with the same sandboxing headers; reading it records no open. A link keeps the logo it was shared with until it expires, even if the admin replaces it. The evidence upload page (AIV-P2-079) reads its branding live, from the workspace the token belongs to and nothing else in the request, while the link opens the page (waiting, or sent and not expired); its logo is served the same way at `/r/<token>/logo`, not kept by the browser (`no-cache`), so a replaced logo shows on the next view. A dead or unknown link shows Credalent's header and names no workspace. `shortcut:` the logo sits in the private `evidence` container, which every clean non-CV upload uses; email reaches it through the web app's `/l/logo/<token>` route (option 3, built in AIV-P2-078); it moves if the owner chooses a storage option for email.
- **Decision for the owner: how an email shows the logo** (needed by AIV-P2-078, not before). An email client fetches the image without signing in, so it needs a public URL or an attachment. Options:
  1. A public, read-only `logos` container in the UAE North storage account, holding only rasterised logos at opaque paths. Needs `allowBlobPublicAccess: true` on the account, which today refuses public access for every container: a posture change on the account that holds CVs.
  2. A separate storage account in UAE North for logos only, with public read. Keeps the CV account closed; one more resource.
  3. A public route of the web app (`/brand/<opaque id>.png`), serving only logos. No storage change; the logo is down when the app is.
  4. An inline (CID) attachment in each email. No public URL at all; larger emails, and some clients show it as an attachment.

  Whichever is chosen, an SVG is rasterised to PNG for email (email clients do not render SVG reliably), which needs an image library in the worker (a new dependency, AGENTS.md 6).

  **Built for now (AIV-P2-078, 8 Dec 2026):** option 3, as it needs no infrastructure change: `/l/logo/<token>`, a public route of the web app whose token is the workspace and logo file ids signed with a key derived from the email key, reading the clean `workspace_logo` file under row-level security in that workspace, with the sandboxing headers above. Only a PNG logo is put in an email; an SVG logo shows the initials tile until it is rasterised (a `shortcut:`, no new dependency). The owner may still choose another option; the email takes whatever URL the composition gives it.

### 3. Name and "Powered by Credalent"

- The workspace name (shown in emails, the candidate pages and decision packs) is the existing workspace name, edited in Settings by an admin and audited.
- **"Powered by Credalent" is mandatory**, in small type, on every branded email, candidate page and decision pack. No plan, setting or role can turn it off.
- Emails from Credalent itself (receipts, sign-in links, invitations to Credalent) keep the Credalent logo and are not branded (ELayout).

### 4. Sender

- Always sent from the platform's ACS-verified domain unless point 5 applies; the workspace never supplies a From address.
- **Display name:** "<recruiter> via <workspace>" on emails a person wrote or sent (an evidence request, a message to candidates), "<workspace>" on automatic ones (application received, decision letters).
- **Reply-to** is the recruiter who sent it.
- **Decision for the owner:** (a) the platform's own sending domain for the pilot (dev uses the Azure-managed `azurecomm.net` address, which has low limits and reads as untrusted), and the address on it (`no-reply@…` or `hiring@…`); (b) whether a workspace may set a shared inbox as reply-to instead of the recruiter.

### 5. A workspace's own sending domain on Azure Communication Services

How it works (not built; AIV-P5-021):

- A custom domain is a `Microsoft.Communication/emailServices/domains` resource with `domainManagement: 'CustomerManaged'` under the same Email Communication Service, linked to the Communication Services resource (`linkedDomains`), with its sender usernames as `senderUsernames` children.
- The customer's DNS administrator adds the records ACS shows for that domain: a TXT record proving ownership, the SPF TXT record, and the two DKIM CNAME records; ACS verifies each. DMARC is the customer's own TXT record (`_dmarc`); ACS does not verify it, and the runbook asks for `p=quarantine` or stricter.
- **When verification fails or lapses**, mail goes from the platform domain (point 4) and Settings tells the admin which record is missing; nothing waits or is dropped.
- **Residency.** A custom domain lives under the existing Email Communication Service, so it takes that resource's data location, `UAE` (both resources are `global` with `dataLocation: 'UAE'` today, the same setting the platform domain already uses). What Microsoft documents is that the data location governs data at rest; this ADR has not found a statement on where a message is processed in transit.
- **Decision for the owner:** (a) whether ACS Email with `dataLocation: 'UAE'` meets AGENTS.md 1.10 for the pilot and production, after confirming with Microsoft where email content is processed; if it does not, the options are to keep ACS for the platform domain only and send nothing branded with candidate data until confirmed, or to choose another in-region sender and record it in a new ADR; (b) who creates a customer's domain resource: the owner through Bicep per customer (simple, slow), or the app at runtime (needs the app identity to hold write rights on the Email Communication Service, which it does not have today); (c) whether custom sending domains are offered in the pilot at all.

### 6. Candidate page address and custom domain: deferred

Not built in AIV-P2-077; Settings does not show them (recorded as deviations). Deferred to AIV-P5-021, where the owner decides:

- **Decision for the owner: the candidate page address.** Either a subdomain per workspace (`<slug>.credalent.<tld>`), which needs a wildcard DNS record and a wildcard certificate brought into Key Vault (Container Apps managed certificates do not cover wildcards), or a path (`credalent.<tld>/c/<slug>`), which needs no DNS or certificate per workspace.
- **Decision for the owner: a customer's own domain** (`careers.yourcompany.com`). On Container Apps this is a custom domain on the web app with a free managed certificate: the customer adds a CNAME to the app's FQDN and an `asuid` TXT record; the binding is added per hostname. Whether it is offered, from which plan, and whether the owner adds each binding by hand (Bicep) or the app does it.

### 7. Plans

APlans puts branding in every plan and the custom domain in Business and up. **Plan gating waits for AIV-P5-013 (#230).** Until then every workspace can set its name, logo and accent, and no workspace has a custom domain.

### 8. An agency's own brand colour (owner, 15 Dec 2026, AIV-P1-551)

A recruitment agency presents candidates to its clients, so the client must recognise the agency at once. The four-accent limit and the 4 px strip are replaced, for the agency-facing places below, by the agency's own colour.

- **Stored as `#RRGGBB`, upper case, in `workspaces.branding.brand_color`** (nullable; a database check enforces the format). A workspace without one keeps its named accent unchanged, so nothing saved before breaks. The server accepts only that format (zod, `brandColorSchema`); free text, CSS functions and named colours are refused, so a stored value can never carry CSS.
- **The text colour is computed, never chosen.** `brandForeground(hex)` is black or white, whichever has more contrast with the colour. With black (not near-black) the better of the two is at least 4.5:1 for every colour (WCAG 2.2; a test walks the RGB cube), so no colour is refused for its contrast and none can fail. Yellow gets dark text, burgundy light text.
- **Scoped variables, no raw hex in features.** `BrandScope` in `@credalent/ui` sets `--agency` and `--on-agency` on a wrapper (and sets nothing for a value that is not `#RRGGBB`); `BrandTile` and `BrandStrip` take `brand` to read them. In email the same two colours are inline styles, from the same function.
- **Where it may appear:** a full-width branded header on the client-facing decision pack and the hiring owner's preview of it (the logo or initials tile, the agency name, the job title, and a faint contour motif in the header's own text colour) and the 4 px bar beside the recruiter's signed note; the same header band and the button in the decision-pack invitation and the agency's other emails (the evidence request, message and results emails use the shared layout); the candidate pages' logo tile, links and primary button (AIV-P2-079); Settings' own swatches and previews. The agency colour is the same in light and dark themes and in dark-mode email: it is an identity, not a theme colour.
- **Where it never appears:** the recruiter app's shell, navigation, buttons and focus ring (Credalent Blue); and, on every branded page and email, scores, the backed fill, claim hatching, evidence classification, strength, confidence, status and warning colours, the AI violet, verification, value-basis markers and the `--hl` highlighter. Branding marks the agency, never what the evidence says. This keeps AGENTS.md 1.6 and 1.8 whole: paying and branding never reach assessment or ranking.
- **Tenancy and logo.** Branding is one row per workspace under forced row-level security; only admins (`workspace.settings`) write it, audited as `workspace.settings_changed` with the old and new value. A shared pack reads its agency's branding in the link's own workspace only. The logo keeps point 2's rules (PNG or SVG, square, at least 256 px for a raster, scanned, served sandboxed, SVG only through `<img>`); a stored brand colour adds no new file or URL.
- **Not decided here:** the agency's recruiter name and signature come from the signed-in recruiter who prepares the pack (their own display name), not from a workspace setting.

## Consequences

- Branding never brings a raw hex value into a feature: a named accent token, or the agency's validated `brand_color` through `BrandScope`'s `--agency` and `--on-agency` (point 8), with a computed readable text colour.
- The highlighter keeps one meaning on branded pages and emails; the accent marks the workspace, not evidence.
- The workspaces module owns a `branding` record per workspace (row-level security forced) and `getBranding(ctx)`; the files module has the `workspace_logo` purpose. Other modules read branding through the contract only.
- An email shows a PNG logo through the web app's public `/l/logo/<token>` route (point 2, built in AIV-P2-078); the owner's choice there may still move it. Custom sending domains, the candidate page address and custom domains cannot ship until points 5 and 6 are decided.
- The owner's steps (DNS, Key Vault, Bicep) are in the runbook: [pilot-environment.md, "Workspace branding and sending domains"](../runbooks/pilot-environment.md#workspace-branding-and-sending-domains-adr-016).
