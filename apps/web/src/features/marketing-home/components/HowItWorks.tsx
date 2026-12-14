// AIV-P1-531: one example per stage in place of the static R-Website tiles, shared with the guided dialog.
import { Card, Tile } from '@credalent/ui';
import { BriefcaseBusiness, ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { column, sectionTitle } from '../domain/layout.ts';
import { Reveal } from './Reveal.tsx';

export type Step = { title: string; caption: string; example: ReactNode };
export type Selection = { selected: number; select: (index: number) => void };
type Props = Selection & {
  id: string;
  eyebrow: string;
  title: ReactNode;
  jobTitle: string;
  sample: string;
  steps: readonly Step[];
};

export function HowItWorks({ selected, select, id, eyebrow, title, jobTitle, sample, steps }: Props) {
  return (
    <section className={`${column} mk-block`} aria-labelledby={id}>
      <Reveal>
        <p className="mk-kicker">{eyebrow}</p>
        <h2 className={sectionTitle} id={id} tabIndex={-1}>
          {title}
        </h2>
        <div className="mk-split mt-10 items-center">
          <ol className="mk-steps">
            {steps.map((step, i) => (
              <li key={step.title}>
                <h3>
                  <button type="button" aria-pressed={selected === i} onClick={() => select(i)}>
                    <span aria-hidden>{String(i + 1).padStart(2, '0')}</span>
                    {step.title}
                    <ChevronDown size={18} aria-hidden />
                  </button>
                </h3>
                {selected === i && <p>{step.caption}</p>}
              </li>
            ))}
          </ol>
          <div className="mk-canvas">
            <Card flush className="w-full max-w-112 shadow-float" contentClassName="p-5 sm:p-8">
              <div className="mb-5 flex items-center gap-3 border-b border-border pb-5">
                <Tile>
                  <BriefcaseBusiness size={21} />
                </Tile>
                <div>
                  <b>{jobTitle}</b>
                  <p className="text-meta text-text-2">{sample}</p>
                </div>
              </div>
              <div aria-live="polite" aria-atomic>
                <div key={selected} className="mk-example">
                  {steps[selected]?.example}
                </div>
              </div>
            </Card>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
