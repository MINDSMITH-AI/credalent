import { Avatar } from '@credalent/ui';
import { sample } from '../domain/sample.ts';
import { Section, State } from './Section.tsx';

/** A person's initials disc (AIV-P1-519): the three sizes, and the icon for a person with no name. */
export function AvatarSection() {
  return (
    <Section id="avatar" title={sample.sections.avatar}>
      <State title={sample.avatar.sizes}>
        <div className="flex items-center gap-4">
          <Avatar name={sample.avatar.name} />
          <Avatar name={sample.avatar.name} size="lg" />
          <Avatar name={sample.avatar.name} size="xl" />
        </div>
      </State>
      <State title={sample.avatar.unnamed}>
        <Avatar name="" />
      </State>
    </Section>
  );
}
