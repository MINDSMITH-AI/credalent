// Credalent Blue Ring (.cr-ring): the solid arc is backed by evidence, the dotted arc what still rests on claims, the
// track unknown. The solid arc is the backed score only, never the "up to" bound (AGENTS.md 1.6). Values arrive as props;
// scoring lives in @credalent/assessment. Strokes are the ring-* utilities in styles.css, with their forced-colours fallback.

import { cx } from './cx.ts';

// 128 px on a profile header, 112 px on a summary card, 88 px in the sign-in panel's card, 64 px inline (number only); the stroke stays 10 px.
const sizes = { profile: 128, summary: 112, compact: 88, inline: 64 } as const;
const STROKE = 10;
// .cr-ring .c: 2 px dashes, 2.6 px apart, starting clear of the solid arc's round cap.
const DASH = 2;
const GAP = 2.6;
const CAP_CLEARANCE = 8.6;

export type RingProps = {
  /** The backed score (or a share done), a whole number from 0 to 100: the solid arc. */
  value: number;
  /** The ceiling if every open claim holds, value to 100: the dotted arc runs from value to it. Defaults to value. */
  upTo?: number | undefined;
  /** The accessible name, with both numbers: "68 of 100 backed by evidence · up to 84 if claims hold", from i18n. */
  label: string;
  /** The one word under the number ("backed"), from i18n; not drawn inline. */
  unit?: string | undefined;
  /** "%", from i18n, drawn smaller beside the number. */
  percentSign?: string | undefined;
  /** Shown instead when the values are inconsistent. */
  unavailableLabel: string;
  size?: keyof typeof sizes;
  /** `ok`: teal, only for a completed, verified set (the credalent-blue DataViz rule). Default: the brand fill. */
  tone?: 'ok' | undefined;
};

/**
 * The dash list for the claim arc: short dashes from `from` that never pass `to` (AGENTS.md 1.6: the claim range is
 * never drawn wider than it is), then a gap past the end. A range shorter than one dash is one dash of its own length.
 */
function claimDashes(from: number, to: number, circumference: number) {
  const length = to - from;
  if (length < DASH) return `${length} ${circumference}`;
  const count = Math.floor((length + GAP) / (DASH + GAP));
  return `${Array.from({ length: count }, () => `${DASH} ${GAP}`).join(' ')} 0 ${circumference}`;
}

const whole = (n: number) => Number.isInteger(n) && n >= 0 && n <= 100;

export function Ring({
  value,
  upTo = value,
  label,
  unit,
  percentSign,
  unavailableLabel,
  size = 'profile',
  tone,
}: RingProps) {
  if (!(whole(value) && whole(upTo) && value <= upTo)) {
    // A wrong number must never reach a recruiter: loud in development (as ScoreBar), plain in production.
    if (process.env['NODE_ENV'] !== 'production') throw new Error('Ring: values out of range');
    return <span className="text-meta text-text-2">{unavailableLabel}</span>;
  }
  const px = sizes[size];
  const r = px / 2 - STROKE / 2;
  const c = 2 * Math.PI * r;
  const backed = (value / 100) * c;
  const end = (upTo / 100) * c;
  // Clear the backed arc's round cap, unless the claim is too short for it: then start at the backed end.
  const start = value > 0 && end - backed >= CAP_CLEARANCE + DASH ? backed + CAP_CLEARANCE : backed;
  const circle = { cx: px / 2, cy: px / 2, r, fill: 'none', strokeWidth: STROKE };
  return (
    <span
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a drawn ring and its number, named as one image
      role="img"
      aria-label={label}
      className="relative inline-grid shrink-0 place-items-center"
      style={{ width: px, height: px }}
    >
      <svg
        width={px}
        height={px}
        viewBox={`0 0 ${px} ${px}`}
        className="absolute inset-0 -rotate-90"
        aria-hidden="true"
      >
        <circle {...circle} className="ring-track" />
        {value > 0 && (
          <circle
            {...circle}
            data-part="backed"
            className={tone === 'ok' ? 'ring-ok' : 'ring-backed'}
            strokeLinecap="round"
            strokeDasharray={`${backed} ${c}`}
          />
        )}
        {upTo > value && (
          <circle
            {...circle}
            data-part="claimed"
            className="ring-claim"
            strokeDasharray={claimDashes(start, end, c)}
            strokeDashoffset={-start}
          />
        )}
      </svg>
      <span className="flex flex-col items-center" aria-hidden="true">
        <b
          className={cx(
            'font-bold tracking-tight tabular-nums',
            // The preview's 35/26/17 px: the title step, .cr-ring__in's 26 px, the card step.
            size === 'inline' ? 'text-card' : size === 'profile' ? 'text-title' : 'text-ring',
          )}
        >
          {value}
          {percentSign && <span className="text-card">{percentSign}</span>}
        </b>
        {/* Inherits the text colour (not text-3), so it reads on a light card and on the ink band alike; never faded, which
            failed the contrast rule wherever that colour is already grey (Compare). */}
        {unit && size !== 'inline' && <span className="text-caption">{unit}</span>}
      </span>
    </span>
  );
}
