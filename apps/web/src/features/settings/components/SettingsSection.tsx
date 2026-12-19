import { Card } from '@credalent/ui';
import type { ReactNode } from 'react';
import type { SettingsSectionId } from '../domain/settings.ts';

type Props = {
  id: SettingsSectionId;
  title: string;
  lead?: ReactNode;
  /** The section's action beside its title ("Invite member"), secondary: one primary per view. */
  action?: ReactNode;
  /** Cards that follow the section's own card ("What each role can do"). */
  after?: ReactNode;
  children?: ReactNode;
};

/** One settings section (AIV-P1-108): a card with its title and lead, the target of a "Settings sections" link. */
export function SettingsSection({ id, title, lead, action, after, children }: Props) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex scroll-mt-6 flex-col gap-6">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3 pb-1.5">
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 id={`${id}-title`} className="font-display text-section text-text">
              {title}
            </h2>
            {lead && <p className="text-meta text-text-2">{lead}</p>}
          </div>
          {action}
        </div>
        {children}
      </Card>
      {after}
    </section>
  );
}
