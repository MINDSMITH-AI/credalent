'use client';

import { ArrowDownIcon, ArrowRightIcon, ArrowUpIcon, CheckIcon, IconButton, IconRadioGroup } from '@credalent/ui';
import { sample } from '../domain/sample.ts';
import { Section } from './Section.tsx';

const icons = [
  [sample.icons.agree, <CheckIcon key="check" />],
  [sample.icons.higher, <ArrowUpIcon key="up" />],
  [sample.icons.lower, <ArrowDownIcon key="down" />],
  [sample.icons.next, <ArrowRightIcon key="right" />],
] as const;

/** The Calibrate controls' icons (AIV-P2-071), each as an icon-only button with its tooltip and accessible name. */
export function IconsSection() {
  return (
    <Section id="icons" title={sample.sections.icons}>
      <div className="flex flex-wrap gap-2">
        {icons.map(([label, icon]) => (
          <IconButton key={label} label={label} icon={icon} />
        ))}
      </div>
      <IconRadioGroup
        legend={sample.icons.group}
        value="agree"
        onValueChange={() => undefined}
        options={icons.slice(0, 3).map(([word, icon]) => ({ value: word, label: icon, word }))}
      />
    </Section>
  );
}
