'use client';

import {
  ArrowDownIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  BellButton,
  Button,
  CheckIcon,
  CloseIcon,
  IconButton,
  IconRadioGroup,
  PencilIcon,
  SendIcon,
  SparkleIcon,
} from '@credalent/ui';
import { sample } from '../domain/sample.ts';
import { Section } from './Section.tsx';

const icons = [
  [sample.icons.agree, <CheckIcon key="check" />],
  [sample.icons.higher, <ArrowUpIcon key="up" />],
  [sample.icons.lower, <ArrowDownIcon key="down" />],
  [sample.icons.next, <ArrowRightIcon key="right" />],
  [sample.icons.edit, <PencilIcon key="pencil" />],
  [sample.icons.leaveOut, <CloseIcon key="close" />],
  [sample.icons.propose, <SendIcon key="send" />],
] as const;

/**
 * The Calibrate controls' icons (AIV-P2-071, AIV-P2-142, AIV-P2-072), each as an icon-only button with its tooltip and
 * accessible name, and the sparkle beside the words of "Calibrate with AI", never on its own. The close icon is also
 * "Keep version N".
 */
export function IconsSection() {
  return (
    <Section id="icons" title={sample.sections.icons}>
      <div className="flex flex-wrap gap-2">
        {icons.map(([label, icon]) => (
          <IconButton key={label} label={label} icon={icon} />
        ))}
        <Button variant="primary">
          <SparkleIcon />
          {sample.icons.ai}
        </Button>
        <BellButton label={sample.icons.bell} count={3} />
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
