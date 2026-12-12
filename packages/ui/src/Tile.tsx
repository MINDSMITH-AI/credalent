import type { ReactNode } from 'react';
import { cx } from './cx.ts';

export type TileTone = 'brand' | 'ok' | 'warn' | 'err' | 'ai';

export type TileProps = {
  tone?: TileTone;
  /** An 18 px icon (aria-hidden); the row's text carries the meaning. */
  children: ReactNode;
  className?: string;
};

const tones: Record<TileTone, string> = {
  brand: 'bg-brand-subtle text-brand-text',
  ok: 'bg-ok-bg text-ok-text',
  warn: 'bg-warn-bg text-warn-text',
  err: 'bg-err-bg text-err-text',
  ai: 'bg-ai-bg text-ai-text',
};

/** Credalent Blue `.cr-tile`: a 40 px rounded square holding one icon, leading a row. Decorative; pair it with a word. */
export function Tile({ tone = 'brand', children, className }: TileProps) {
  return (
    <span
      aria-hidden="true"
      className={cx('grid size-10 flex-none place-items-center rounded-control text-label', tones[tone], className)}
    >
      {children}
    </span>
  );
}
