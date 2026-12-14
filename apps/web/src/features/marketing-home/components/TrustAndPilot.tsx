// AIV-P1-531: the approved questions replace the static trust columns. The shared ink panel keeps one action.
import { Accordion, buttonClassName, Panel } from '@credalent/ui';
import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { column, sectionTitle } from '../domain/layout.ts';
import { Reveal } from './Reveal.tsx';

export type TrustAndPilotProps = {
  id: string;
  eyebrow: string;
  trustTitle: ReactNode;
  principles: readonly { title: string; body: string }[];
  pilotTitle: ReactNode;
  pilotBody: string;
  action: string;
  href: string;
};

export function TrustAndPilot(p: TrustAndPilotProps) {
  return (
    <div className={`${column} pb-12`}>
      <Reveal className="mk-block mk-split">
        <div>
          <p className="mk-kicker">{p.eyebrow}</p>
          <h2 id={p.id} tabIndex={-1} className={sectionTitle}>
            {p.trustTitle}
          </h2>
        </div>
        <div className="mk-questions">
          {p.principles.map(({ title, body }, i) => (
            <Accordion key={title} title={title} defaultOpen={i === 0}>
              <p className="max-w-prose text-text-2">{body}</p>
            </Accordion>
          ))}
        </div>
      </Reveal>
      <Reveal>
        <Panel
          className="public-ink mk-closing"
          title={p.pilotTitle}
          action={
            <a className={buttonClassName('secondary', 'large')} href={p.href}>
              {p.action}
              <ArrowRight aria-hidden size={20} className="rtl:-scale-x-100" />
            </a>
          }
        >
          {p.pilotBody}
        </Panel>
      </Reveal>
    </div>
  );
}
