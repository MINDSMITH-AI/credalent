// The contour motif behind the client pack's agency header (the approved agency reference): nested rounded squares in
// the header's own text colour, faint, decorative, left out in forced-colours mode. Presentational only.
export function BrandMotif({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 450 380"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      className={className}
    >
      {Array.from({ length: 25 }, (_, i) => (
        <rect
          key={i}
          x={52 + i * 4}
          y={35 + i * 3}
          width={310 - i * 6}
          height={310 - i * 6}
          rx={80 - i * 2}
          transform={`rotate(${i * 2 + 20} 215 190)`}
        />
      ))}
    </svg>
  );
}
