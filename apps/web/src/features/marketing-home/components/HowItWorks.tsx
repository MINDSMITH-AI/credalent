import { Card, Mix, Ring, Tile } from '@credalent/ui';
import { ClipboardCheck, FileSearch, MessagesSquare, ListChecks, UserCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { column, sectionTitle } from '../domain/layout.ts';
import { howSteps, valueKeys } from '../domain/sections.ts';
import { Reveal } from './Reveal.tsx';

// AIV-P1-516: what a team gets and the four steps, from R-Website (docs/01-design/artboards/R-Website.dc.html).
// Deviations, each for a rule or data Credalent does not hold:
// - step 1 "Define" draws a tile where the artboard draws a ring of "6 skills": a Ring is a score out of 100, and six
//   skills is not one;
// - the figures in steps 2 and 3 are the hero card's synthetic sample (72 of 100, up to 85), said so under the steps;
// - the tiles are 40 px, the shared Tile's size, where the artboard draws 48 and 64 px.

export type HowItWorksProps = {
  values: readonly { key: (typeof valueKeys)[number]; title: string; body: string }[];
  title: string;
  steps: readonly { key: (typeof howSteps)[number]; title: string; caption: string }[];
  /** "Illustrative figures from the sample candidate above. Synthetic data." */
  illustrative: string;
  visual: { ringLabel: string; ringUnit: string; mixLabel: string; unavailable: string };
  /** The sample's backed score and ceiling, the hero card's. */
  sample: { backed: number; upTo: number };
};

const valueIcons = { criteria: ListChecks, sources: FileSearch, interview: MessagesSquare };
const icon = 'size-5';

export function HowItWorks({ values, title, steps, illustrative, visual, sample }: HowItWorksProps) {
  const visuals: Record<(typeof howSteps)[number], ReactNode> = {
    define: (
      <Tile>
        <ClipboardCheck aria-hidden="true" className={icon} />
      </Tile>
    ),
    collect: (
      <span className="w-40">
        <Mix backed={5} claim={3} unknown={2} label={visual.mixLabel} unavailableLabel={visual.unavailable} />
      </span>
    ),
    score: (
      <Ring
        size="summary"
        value={sample.backed}
        upTo={sample.upTo}
        label={visual.ringLabel}
        unit={visual.ringUnit}
        unavailableLabel={visual.unavailable}
      />
    ),
    decide: (
      <Tile>
        <UserCheck aria-hidden="true" className={icon} />
      </Tile>
    ),
  };
  return (
    <>
      <section className={`${column} pt-[clamp(48px,6vw,80px)]`}>
        <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] gap-x-12 gap-y-8">
          {values.map((v, i) => {
            const Icon = valueIcons[v.key];
            return (
              <Reveal as="li" key={v.key} index={i} className="flex flex-col items-start gap-2.5">
                <Tile>
                  <Icon aria-hidden="true" className={icon} />
                </Tile>
                <h2 className="text-section">{v.title}</h2>
                <p className="text-body text-text-2">{v.body}</p>
              </Reveal>
            );
          })}
        </ul>
      </section>

      <section
        aria-labelledby="how-it-works"
        className={`${column} flex flex-col gap-8 pt-[clamp(56px,7vw,104px)] pb-[clamp(32px,4vw,56px)]`}
      >
        {/* tabIndex -1: the header's "How it works" link moves focus here, not only the scroll position. */}
        <h2 id="how-it-works" tabIndex={-1} className={`${sectionTitle} max-w-[22ch]`}>
          {title}
        </h2>
        <ol className="grid grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] gap-4">
          {steps.map((s, i) => (
            <Reveal as="li" key={s.key} index={i} className="flex">
              <Card as="div" className="flex-1" contentClassName="flex flex-col items-center gap-3 text-center">
                <div className="grid h-22 place-items-center">{visuals[s.key]}</div>
                <h3 className="text-card">{s.title}</h3>
                <span className="text-meta text-text-3">{s.caption}</span>
              </Card>
            </Reveal>
          ))}
        </ol>
        <p className="text-meta text-text-3">{illustrative}</p>
      </section>
    </>
  );
}
