'use client';

import { buttonClassName } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { ReactNode } from 'react';

/**
 * The not-found page's one way back (AIV-P1-495). A not-found page gets no route params, so `:jobId` in `href` is
 * filled from the address that failed, whatever its depth (`/packs/<unknown>/preview` too). With a param missing it
 * goes to the desk: no half-built address.
 */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  const params = useParams<Record<string, string>>();
  const complete = [...href.matchAll(/:(\w+)/g)].every(([, name]) => params[name ?? '']);
  const resolved = href.replace(/:(\w+)/g, (_, name: string) => params[name] ?? '');
  return (
    // Built from known segments and an opaque id, which typed routes cannot check.
    <Link href={(complete ? resolved : '/app') as Route} className={buttonClassName('primary')}>
      {children}
    </Link>
  );
}
