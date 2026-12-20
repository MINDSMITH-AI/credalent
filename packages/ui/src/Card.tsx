import type { ComponentProps, ElementType, ReactNode, Ref } from 'react';
import { cx } from './cx.ts';
import { Skeleton } from './Skeleton.tsx';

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
  as?: 'div' | 'section' | 'article' | 'aside' | 'li' | 'fieldset';
  /**
   * default: a card on the page. ink: outlined in ink to mark a decision. raised: the hero or a preview, lifted.
   * page: a frame drawn on the page background. inset: a group or row inside a card (no shadow, tight padding).
   * info and warn: a tinted notice with its own icon and words (the file-import dialog's notes).
   * menu: a popover menu (never clips, so a focus ring shows). panel: an ink-filled step.
   * dock: an edge-to-edge bar below lg, a card from lg.
   */
  tone?: 'default' | 'ink' | 'raised' | 'page' | 'inset' | 'info' | 'warn' | 'menu' | 'panel' | 'dock';
  /** The visible caption of a fieldset card (its first child, as a fieldset needs). */
  legend?: ReactNode;
  /** No padding, for a card whose content (a table, a list, an image) runs to its edges. */
  flush?: boolean;
  /** Layout for the body region (flex, gap) when the content is not a plain block. */
  contentClassName?: string;
};

const tones = {
  default: ['border-border bg-surface shadow-1', 'p-6 max-sm:p-4'],
  ink: ['border-2 border-text bg-surface shadow-1', 'p-6 max-sm:p-4'],
  raised: ['border-border-strong bg-surface-raised shadow-pop', 'p-6 max-sm:p-4'],
  page: ['border-border bg-bg shadow-1', 'p-6 max-sm:p-4'],
  inset: ['border-border bg-surface', 'p-3 max-sm:p-2'],
  info: ['border-info-border bg-info-bg text-info-text', 'px-4 py-2.5'],
  warn: ['border-warn-border bg-warn-bg text-warn-text', 'px-4 py-2.5'],
  menu: ['border-border bg-surface-raised shadow-pop', 'p-1'],
  panel: ['border-panel bg-panel text-on-panel', 'p-3 max-sm:p-2'],
  dock: ['border-border bg-surface shadow-1 max-lg:rounded-none max-lg:border-x-0 max-lg:border-b-0', 'p-6 max-lg:p-4'],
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
      className={cx(
        tone !== 'menu' && 'overflow-hidden',
        'rounded-card border',
        tones[tone][0],
        !flush && tones[tone][1],
        className,
      )}
      {...props}
    >
      {legend && <legend className="px-1 text-meta font-bold text-text">{legend}</legend>}
      {title && <Heading className="mb-3 font-display text-section text-text">{title}</Heading>}
      {/* The status stays mounted so a change of its text is announced; the busy region holds the content. */}
      {loadingLabel && <output className="sr-only">{loading ? loadingLabel : ''}</output>}
      <div aria-busy={loading || undefined} className={contentClassName}>
        {loading ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="w-3/4" />
            <Skeleton className="w-full" />
            <Skeleton className="w-1/2" />
          </div>
        ) : (
          children
        )}
      </div>
    </Tag>
  );
}

export type CardHeadProps = {
  title: ReactNode;
  /** For the card's aria-labelledby. */
  id?: string;
  /** Heading level of the title (h3 by default). */
  level?: 2 | 3 | 4;
  /** The one link (or button) at the end of the row, e.g. "All 12 candidates". */
  action?: ReactNode;
  className?: string;
};

/** `.cr-card__head`: the heading row of a flush Card, on 24 px padding, with one link at the end. */
export function CardHead({ title, id, level = 3, action, className }: CardHeadProps) {
  const Heading = `h${level}` as const;
  return (
    <div className={cx('flex flex-wrap items-center justify-between gap-3 p-6', className)}>
      <Heading id={id} className="font-display text-section text-text">
        {title}
      </Heading>
      {action}
    </div>
  );
}
