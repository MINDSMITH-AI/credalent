import { cx } from './cx.ts';
import { PeopleIcon } from './FlagIcons.tsx';
import { initials } from './initials.ts';

export type AvatarSize = 'standard' | 'lg' | 'xl';

export type AvatarProps = {
  /** Blank when no name is known: the avatar shows the neutral person icon. */
  name: string;
  size?: AvatarSize;
  className?: string;
};

const sizes: Record<AvatarSize, string> = {
  standard: 'size-10 text-label',
  lg: 'size-16 text-avatar-lg',
  xl: 'size-24 text-avatar-xl',
};

/** Credalent Blue `.cr-avatar`: a person's initials on a round disc. Decorative; the name beside it says who. */
export function Avatar({ name, size = 'standard', className }: AvatarProps) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        'grid flex-none place-items-center rounded-full bg-brand-subtle font-bold text-brand-text',
        sizes[size],
        className,
      )}
    >
      {initials(name) || <PeopleIcon />}
    </span>
  );
}
