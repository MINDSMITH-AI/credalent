'use client';

import { useEffect, useRef, type ReactNode } from 'react';

export type RevealProps = {
  children: ReactNode;
  /** Position in its group: each item starts one 150 ms step (--motion-duration) after the one before. */
  index?: number;
  as?: 'div' | 'li';
  className?: string;
};

/**
 * Arms a below-the-fold element for a one-time entrance once the page has hydrated and motion is allowed. The server
 * markup carries no hidden state, so without JavaScript or under reduced motion the content is simply there; only the
 * transform moves (marketing.css `[data-reveal]`), so content is never invisible either.
 */
function useRevealOnScroll<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight) return;
    el.dataset.reveal = 'pending';
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        el.dataset.reveal = 'done';
        observer.disconnect();
      },
      { rootMargin: '0px 0px -10% 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return ref;
}

/** Rises into place the first time it scrolls into view. */
export function Reveal({ children, index = 0, as = 'div', className = '' }: RevealProps) {
  const ref = useRevealOnScroll<HTMLDivElement & HTMLLIElement>();
  const Tag = as;
  return (
    <Tag
      ref={ref}
      className={`mk-reveal ${className}`}
      style={{ transitionDelay: `calc(${index} * var(--motion-duration))` }}
    >
      {children}
    </Tag>
  );
}

/** An ink rule drawn from the start edge as it scrolls into view; drawn in full without JavaScript or under reduced motion. */
export function DrawnRule({ index = 0 }: { index?: number }) {
  const ref = useRevealOnScroll<HTMLSpanElement>();
  return (
    <span
      ref={ref}
      aria-hidden="true"
      className="mk-rule block h-0.5 origin-left bg-text rtl:origin-right"
      style={{ transitionDelay: `calc(${index} * var(--motion-duration))` }}
    />
  );
}
