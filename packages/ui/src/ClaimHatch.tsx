/** `score-hatch` as an SVG pattern: a chart fills a claim with `url(#id)` (AGENTS.md 1.6: a claim is never solid). */
export function ClaimHatch({ id }: { id: string }) {
  return (
    <pattern id={id} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
      <rect width="5" height="5" className="fill-claim-a" />
      <rect width="2" height="5" className="fill-claim-b" />
    </pattern>
  );
}
