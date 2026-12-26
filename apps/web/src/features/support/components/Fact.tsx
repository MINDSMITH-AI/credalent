import type { ReactNode } from 'react';

/** One label and value of a `<dl>`, on one line where it fits. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border pt-2.5">
      <dt className="text-text-2">{label}</dt>
      <dd className="min-w-0 text-end font-bold wrap-anywhere text-text">{children}</dd>
    </div>
  );
}
