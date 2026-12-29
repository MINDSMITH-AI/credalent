# ADR-032: Workspace tax invoices: our own PDF and numbers, sent by a person, paid by bank transfer

- **Status:** Accepted, 11 Dec 2026, except points 11 and 12, which are **pending the tax adviser's written advice**: no real customer is invoiced before they are settled. Decider: the owner, for the rule in points 1 to 5 and 13, countries and their VAT treatment as master data included ([#1363](https://github.com/MINDSMITH-AI/credalent/issues/1363), [#1387](https://github.com/MINDSMITH-AI/credalent/issues/1387)). How each rule is kept in the software (the UAE as the default country, the refusal to send a reverse charge, an undone invoice keeping its number), and points 6 to 10, are the developer's, 28 Dec 2026; the owner can change them.
- **Tickets:** AIV-P5-036 (#1363, closed as not planned on the owner's word, 29 Dec 2026: the adviser's advice is still outstanding, and points 2, 11, 12 and 13 still wait for it), AIV-P5-074 (#1399), AIV-P5-075 (#1400), AIV-P5-046 to AIV-P5-051 (#1373 to #1378), AIV-P5-053 (#1380), AIV-P5-069 (#1381); epic #291
- **Extends:** [ADR-012](ADR-012-operator-console.md) (operator console) and [ADR-023](ADR-023-plan-features-gate-the-app.md) (plans)

## Context

Workspaces pay by invoice. A tax invoice cannot be taken back once issued, so its rules are written down before one is sent.

The owner, 11 Dec 2026: "**UAE only for now.** One UAE entity issues every invoice; 5% VAT in AED; invoices in English." "`CR-INV-<year>-<nnnn>`, gap-free, assigned when issued, never at draft; credit notes in their own series `CR-CN-<year>-<nnnn>`; an issued invoice is never edited, only credited." "Named operators only".

Prices are not decided here. The artboards' prices are test numbers, in AED only with no SAR list; the real ones are set before launch (AIV-P5-013, #230).

## Decision

1. **One UAE entity issues every invoice**, with its legal name, address and TRN, and the customer's TRN when it has one. _Why:_ Credalent sells in the UAE only, so a second entity has nothing to invoice.
2. **VAT is the rate of the customer's billing country in force on the day of issue** (the UAE unless its details name another, AIV-P5-074), read from the VAT master data and kept on the invoice. AED only, in integer minor units with the ISO code. The time comes from the injected clock. An invoice's day is the UAE calendar day (UTC+4), because the issuer is a UAE entity, and it is stored and printed as that day (the developer's choice; #1363 says the customer workspace's time zone). A reverse-charge invoice has no VAT and must carry a legal statement that the adviser has not given yet (#1363): until then it stays a draft and the server refuses to send it. An invoice whose send was undone keeps its number, so one whose customer then moves to such a country holds that number until the wording exists or the customer moves back. _Why:_ a later rate must not change an invoice already sent.
3. **Two series without gaps:** `CR-INV-<year>-<nnnn>` and `CR-CN-<year>-<nnnn>`. The number is given when the document is sent, never to a draft (#1374 said at draft; the owner's decision wins). A send that fails gives its number back. _Why:_ a draft that is never sent would leave a gap in the series.
4. **What was issued never changes.** The PDF, both sides' details, the lines and the totals are kept as sent, and the database refuses to rewrite them. A correction is a credit note. _Why:_ the customer already holds the document.
5. **English only, by named operators.** Only a named operator whose role may change subscriptions (today the Owner) reads, changes or sends an invoice, or changes the finance settings (legal name, TRN, bank details). _Why:_ an invoice cannot be taken back, so few people can send one; wider roles come later.
6. **We draw the PDF ourselves** (`pdfkit`: pure JavaScript, no browser in the container) and send it by our own email. Stripe is not used: it charges a share of each paid invoice and would keep a second record.
7. **Drafts are made by the worker, and sent by a person.** Each month of a subscription gets one draft when it starts, on the subscription's own day, not always the 1st. Nothing is emailed without a confirm.
8. **A send can be undone for 30 seconds**, while the email waits. The draft keeps its number, so the series has no gap.
9. **A credit note takes back quantities of the invoice's own lines**, never a typed amount. The last one takes the VAT that is left, so the notes add up to the invoice exactly.
10. **An unpaid invoice changes nothing else:** no plan ends and no access closes (ADR-023 point 6). Assessment and ranking never read any of it (AGENTS.md 1.8). In the pilot there are no invoices (#703).
11. **Pending adviser: the exact statements** a UAE tax invoice and credit note must carry. Today a credit note names its invoice but prints neither the reason nor that invoice's date.
12. **Pending adviser: how long they are kept**, and how that sits with deleting a workspace. Until then nothing deletes an invoice.
13. **Not at launch: selling outside the UAE.** Credalent sells in the UAE only: no Saudi entity, SAR, 15% VAT or ZATCA e-invoicing. Reverse charge is built (AIV-P5-074, #1399), but the server refuses to send such an invoice until the adviser gives its wording (point 2, #1363). Nothing in the software stops an Owner adding another country with a rate; not doing so is this rule.

## Consequences

- The PDF is kept in the invoice's row (a few KB), not in Blob: one transaction gives the number, keeps the PDF and queues the email.
- The list reads each workspace in turn: fine to a few hundred customers (ADR-012 point 6).
- An Arabic invoice needs an Arabic font and shaping; the embedded font is Latin only. Other letters are refused where they are typed, in a workspace plan's and a feature's name too, and an invoice that still holds one is not sent, so none goes missing from a PDF.
- A draft cannot be thrown away yet: one made for the wrong customer waits until it is used.
