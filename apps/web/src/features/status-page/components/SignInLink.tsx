'use client';

import { buttonClassName } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signInPath } from '@/features/sign-in/domain/signIn.ts';

/** "Sign in" that returns to the page the 401 interrupted; the sign-in page's safeNext still decides where it may go. */
export function SignInLink({ label }: { label: string }) {
  const here = usePathname();
  return (
    <Link href={signInPath(here, '') as Route} className={buttonClassName('primary')}>
      {label}
    </Link>
  );
}
