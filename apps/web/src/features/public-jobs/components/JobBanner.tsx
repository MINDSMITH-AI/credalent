import { Card } from '@credalent/ui';
import type { ReactNode } from 'react';

export function JobBanner({ children }: { children: ReactNode }) {
  return (
    <Card className="relative isolate overflow-hidden bg-linear-to-br from-surface via-surface to-brand-subtle">
      <svg
        className="pointer-events-none absolute end-0 top-0 -z-10 hidden h-full w-2/5 text-brand opacity-20 md:block rtl:-scale-x-100"
        aria-hidden
        viewBox="0 0 500 240"
        preserveAspectRatio="none"
        fill="none"
        stroke="currentColor"
      >
        {Array.from({ length: 36 }, (_, i) => (
          <path
            key={i}
            d={`M0 ${188 + i} C105 ${182 - i * 4} 141 ${-35 + i * 6} 256 ${99 + i * 2} S403 ${235 - i * 7} 546 ${-28 + i * 4}`}
          />
        ))}
      </svg>
      <div className="flex flex-col gap-5 md:max-w-[70%]">{children}</div>
    </Card>
  );
}
