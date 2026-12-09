'use client';

import { Accordion } from '@credalent/ui';
import { sample } from '../domain/sample.ts';
import { Section } from './Section.tsx';

const a = sample.accordion;

/** The shared Accordion (AIV-P1-381), closed and open: the chevron turns, Enter and Space toggle. */
export function AccordionSection() {
  return (
    <Section id="accordion" title={sample.sections.accordion}>
      <Accordion title={a.closed}>
        <p className="pb-2 text-meta text-text-2">{a.body}</p>
      </Accordion>
      <Accordion title={a.open} defaultOpen>
        <p className="pb-2 text-meta text-text-2">{a.body}</p>
      </Accordion>
    </Section>
  );
}
