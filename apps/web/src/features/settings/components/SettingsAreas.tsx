'use client';

import { Accordion, Agent, Card, Tile } from '@credalent/ui';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';

export type SettingsArea = {
  id: string;
  title: string;
  /** The line under the title: what is in the area, or its state. */
  meta: ReactNode;
  icon: ReactNode;
  /** The ids of the sections inside it: a link to `#id` opens the area that holds it. */
  sections: readonly string[];
  /** "Show details", with the area's name, from i18n. */
  toggleLabel: string;
  children: ReactNode;
};

// AIV-P1-516: the six areas of R-Settings (docs/01-design/artboards/R-Settings.dc.html), each an Accordion row; more
// than one can be open. A link to a section (#members, #branding) opens its area.
export function SettingsAreas({
  areas,
  agent,
}: {
  areas: SettingsArea[];
  /** Only for an admin, who may invite: the strip's one suggestion opens "Add people" (AIV-P2-209). */
  agent?: { prompt: string; suggestion: string } | undefined;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [scrollTo, setScrollTo] = useState<string | undefined>(undefined);
  // A key of the section ids, so a re-render with the same areas (a save refreshes the page) never reopens or scrolls.
  const key = JSON.stringify(areas.map((a) => [a.id, a.sections]));
  useEffect(() => {
    const reveal = () => {
      const named = window.location.hash.slice(1);
      const area = (JSON.parse(key) as [string, string[]][]).find(([, sections]) => sections.includes(named));
      if (!area) return;
      setScrollTo(named);
      setOpen((now) => ({ ...now, [area[0]]: true }));
    };
    reveal();
    window.addEventListener('hashchange', reveal);
    return () => window.removeEventListener('hashchange', reveal);
  }, [key]);
  // The panel is hidden until the render that opens it commits: scroll to the section then, set in the same batch as the open state.
  useEffect(() => {
    if (scrollTo) document.getElementById(scrollTo)?.scrollIntoView();
  }, [scrollTo]);
  return (
    <div className="flex flex-col gap-4">
      {agent && (
        <Agent
          prompt={agent.prompt}
          suggestions={[{ id: 'invite', label: agent.suggestion }]}
          onSelect={() => router.push('/app/settings/members/new' as Route)}
        />
      )}
      <Card flush>
        {areas.map((area) => (
          <Accordion
            key={area.id}
            title={area.title}
            meta={area.meta}
            leading={<Tile>{area.icon}</Tile>}
            toggleLabel={area.toggleLabel}
            rowToggles
            open={open[area.id] ?? false}
            onOpenChange={(next) => setOpen((now) => ({ ...now, [area.id]: next }))}
            className="first:border-t-0"
          >
            {area.children}
          </Accordion>
        ))}
      </Card>
    </div>
  );
}
