import type { ReactNode } from 'react';
import { cx } from './cx.ts';

export type PanelProps = {
  /** Mint, small caps: brand-mint is text only on this ink ground. */
  eyebrow?: string;
  /** The headline. */
  title: ReactNode;
  /** One sentence. */
  children?: ReactNode;
  /** One large Button. */
  action?: ReactNode;
  /** Inside a product page under its H1: the headline is a 20 px section heading, not a second page title (AIV-P1-694). */
  section?: boolean;
  className?: string;
};

/** Credalent Blue `.cr-panel`: the ink band (website hero, sign-in, candidate header). One per page. */
export function Panel({ eyebrow, title, children, action, className, section }: PanelProps) {
  return (
    <section className={cx('flex flex-col items-start gap-3 rounded-card bg-panel p-8 text-on-panel', className)}>
      {eyebrow && <p className="text-eyebrow uppercase text-brand-mint">{eyebrow}</p>}
      <h2 className={cx('font-display text-on-panel', section ? 'text-section' : 'text-title')}>{title}</h2>
      {children && <p className="max-w-prose text-body text-on-panel-2">{children}</p>}
      {action}
    </section>
  );
}
