import { cx } from './cx.ts';

export type SkeletonProps = {
  /** Sets the placeholder's shape (height, width); layout only. The default is a 12 px bar. */
  className?: string;
};

/**
 * Credalent Blue `.cr-skel`: a 12 px bar, full radius, score-track colour, no pulse (so nothing moves under reduced motion).
 * Put it inside a region with aria-busy="true" and announce loading in a sibling role="status" (an <output>).
 */
export function Skeleton({ className }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cx('rounded-full bg-score-track', !/(^| )h-/.test(className ?? '') && 'h-3', className)}
    />
  );
}
