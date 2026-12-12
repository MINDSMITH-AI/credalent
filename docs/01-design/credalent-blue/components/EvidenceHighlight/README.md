# EvidenceHighlight

The mint highlight marks a cited, verified fact inside a sentence, and nothing else in the product.

Markup: `<mark class="cr-mark">148 of 171 test cases</mark>`, followed by a `cr-source` line in the mono face naming where it came from, and a link to inspect it. You provide the sentence, the exact span the source supports, and the source.

- Highlight the smallest span the source proves: a number with its unit, a named artefact. Never a whole sentence, never an adjective.
- No highlight on a candidate's own claim. A claim is quoted plainly and carries an amber chip.
- Every highlight has a reachable source. If the source is gone, the highlight goes.
- The highlight never marks search hits, selections, new items or calls to action. It is the one visual a reader should learn to trust.
