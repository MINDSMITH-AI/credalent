import type { ReactNode } from 'react';
import { cx } from './cx.ts';

export type PanelProps = {
  /** Mint, small caps. The only place brand-mint is text, and only on this ink ground. */
  eyebrow?: string;
  /** The headline. */
  title: ReactNode;
  /** One sentence. */
  children?: ReactNode;
  /** One large Button. */
  action?: ReactNode;
  className?: string;
};

/** Credalent Blue `.cr-panel`: the ink band (website hero, sign-in, candidate header). One per page. */
export function Panel({ eyebrow, title, children, action, className }: PanelProps) {
  return (
    <section className={cx('flex flex-col items-start gap-3 rounded-card bg-panel p-8 text-on-panel', className)}>
      {eyebrow && <p className="text-eyebrow uppercase text-brand-mint">{eyebrow}</p>}
      <h2 className="font-display text-title text-on-panel">{title}</h2>
      {children && <p className="max-w-prose text-body text-on-panel-2">{children}</p>}
      {action}
    </section>
  );
}
