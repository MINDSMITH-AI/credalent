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
  /** Class names for the nav from 1024 px up (spacing, `lg:flex-1`). */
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
    <header className="sticky top-0 z-10 max-h-dvh overflow-y-auto border-b border-border bg-surface lg:overflow-visible">
      <div
        className={cx(
          columnClassName,
          'flex flex-wrap items-center justify-between gap-x-2 gap-y-2 py-3 lg:min-h-20 lg:gap-x-5',
        )}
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
