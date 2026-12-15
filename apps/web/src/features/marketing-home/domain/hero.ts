// The website hero's evidence card: Hessa Al Mazrouei from the synthetic cast (docs/00-product/personas.md).
// Fixed demo values, marked Sample on the card and labelled synthetic in the dialog; no candidate data is read here.
// Deviation from the Landing artboard ("weight 25%"): 35 is the seeded demo job's weight (tools/seed/src/cast.ts), so the two agree.
export const heroCandidate = { backed: 72, upTo: 85, rank: 1, total: 38, weight: 35 } as const;

/** The cited span of `text`, found by its exact words so a reworded message cannot shift the highlight. */
export const citeExact = (text: string, phrase: string, sourceId: string) => {
  const start = text.indexOf(phrase);
  return start < 0 ? [] : [{ start, end: start + phrase.length, sourceId }];
};

/** Animate the arc and highlight only before the card becomes visible. The number stays fixed. */
export const playsIntro = (o: { reducedMotion: boolean; onScreen: boolean; entranceOpacity: number }) =>
  !o.reducedMotion && (!o.onScreen || o.entranceOpacity < 0.35);
