import type { AnchorHTMLAttributes } from 'react';
import { cx } from './cx.ts';

/** Credalent Blue `.cr-link`: a text action that goes somewhere. If it changes data, use a Button. */
export function Link({ className, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    // oxlint-disable-next-line jsx-a11y/anchor-has-content -- children arrive through rest
    <a
      {...rest}
      className={cx('inline-flex items-center gap-1 font-bold text-action-text hover:underline', className)}
    />
  );
}
