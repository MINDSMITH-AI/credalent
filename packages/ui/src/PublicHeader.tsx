import type { ReactNode } from 'react';
import { cx } from './cx.ts';
import { NavMenu } from './NavMenu.tsx';

export type PublicHeaderProps = {
  /** The link to the page's home around a `Logo`. */
  logo: ReactNode;
  /** The phone button that opens the links ("Menu"). */
  menuLabel: string;
  navLabel: string;
  /** The links inside the navigation. */
  children: ReactNode;
  /** Class names for the nav from 768 px up (spacing, `md:flex-1`). */
  navClassName?: string | undefined;
  /** Buttons that stay in the row beside the Menu button on a phone. */
  actions?: ReactNode | undefined;
  /** The page column (width and gutters), the same one the page's <main> uses. */
  columnClassName: string;
};

/** AIV-P1-334: the header of every public page (website, candidate site): one row with a Menu button on a phone. */
export function PublicHeader({
  logo,
  menuLabel,
  navLabel,
  children,
  navClassName,
  actions,
  columnClassName,
}: PublicHeaderProps) {
  return (
    <header className="sticky top-0 z-10 border-b border-border bg-bg">
      <div
        className={cx(columnClassName, 'flex flex-wrap items-center justify-between gap-x-2 gap-y-2 py-3 md:gap-x-6')}
      >
        {logo}
        <NavMenu menuLabel={menuLabel} navLabel={navLabel} className={navClassName}>
          {children}
        </NavMenu>
        {actions}
      </div>
    </header>
  );
}
