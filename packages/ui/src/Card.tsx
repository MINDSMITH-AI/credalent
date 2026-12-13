import type { ComponentProps, ElementType, ReactNode, Ref } from 'react';
import { cx } from './cx.ts';

export type SkeletonProps = {
  /** Sets the placeholder's shape (height, width); layout only. */
  className?: string;
};

/**
 * A decorative placeholder in the shape of the coming content; never a spinner over content.
 * Put it inside a region with aria-busy="true" and announce loading in a sibling role="status" (an <output>), as Card does.
 */
export function Skeleton({ className }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cx('animate-pulse rounded-control bg-border motion-reduce:animate-none', className)}
    />
  );
}

export type CardProps = Omit<ComponentProps<'div'>, 'title' | 'ref'> & {
  ref?: Ref<HTMLElement>;
  title?: ReactNode;
  /** Heading level of the title (h3 by default); it takes the `heading` style, 20px (credalent-blue Card). */
  level?: 2 | 3 | 4;
  /** Replaces the body with a Skeleton until the content is ready. */
  loading?: boolean;
  /** Announced while loading, e.g. "Loading evidence", from i18n. */
  loadingLabel?: string;
  /** The element to render, so a card can be a list item, section, article or fieldset and keep its semantics. */
  as?: 'div' | 'section' | 'article' | 'li' | 'fieldset';
  /**
   * default: a card on the page. ink: outlined in ink to mark a decision. raised: the hero or a preview, lifted.
   * page: a frame drawn on the page background. inset: a group or row inside a card (no shadow, tight padding).
   * menu: a popover menu.
   */
  tone?: 'default' | 'ink' | 'raised' | 'page' | 'inset' | 'menu';
  /** The visible caption of a fieldset card (its first child, as a fieldset needs). */
  legend?: ReactNode;
  /** No padding, for a card whose content (a table, a list, an image) runs to its edges. */
  flush?: boolean;
  /** Layout for the body region (flex, gap) when the content is not a plain block. */
  contentClassName?: string;
};

const tones = {
  default: ['border-border bg-surface shadow-1', 'p-6 max-sm:p-3'],
  ink: ['border-2 border-text bg-surface shadow-1', 'p-6 max-sm:p-3'],
  raised: ['border-border-strong bg-surface shadow-pop', 'p-6 max-sm:p-3'],
  page: ['border-border bg-bg shadow-1', 'p-6 max-sm:p-3'],
  inset: ['border-border bg-surface', 'p-3 max-sm:p-2'],
  menu: ['border-border bg-surface-raised shadow-pop', 'p-1'],
} as const;

/** `className` is for layout (margin, width, grid placement), not for overriding padding or colour. */
export function Card({
  as = 'div',
  flush = false,
  tone = 'default',
  legend,
  contentClassName,
  title,
  level = 3,
  loading = false,
  loadingLabel,
  className,
  children,
  ...props
}: CardProps) {
  const Heading = `h${level}` as const;
  const Tag = as as ElementType;
  return (
    <Tag
      className={cx('overflow-hidden rounded-card border', tones[tone][0], !flush && tones[tone][1], className)}
      {...props}
    >
      {legend && <legend className="px-1 text-meta font-semibold text-text">{legend}</legend>}
      {title && <Heading className="mb-3 font-display text-section text-text">{title}</Heading>}
      {/* The status stays mounted so a change of its text is announced; the busy region holds the content. */}
      {loadingLabel && <output className="sr-only">{loading ? loadingLabel : ''}</output>}
      <div aria-busy={loading || undefined} className={contentClassName}>
        {loading ? <Skeleton className="h-24" /> : children}
      </div>
    </Tag>
  );
}
